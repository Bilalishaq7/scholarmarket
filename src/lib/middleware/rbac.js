import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/mongodb';
import { getAuthToken } from '@/lib/api/auth';
import { verifyDashboardToken } from '@/lib/auth/session';
import { auditLog } from '@/lib/api/audit';

export const PERMISSIONS = Object.freeze({
  MANAGE_USERS: 'manage_users',
  APPROVE_CREATOR: 'approve_creator',
  ISSUE_VOUCHERS: 'issue_vouchers',
  DELIST_CONTENT: 'delist_content',
});

const ROLE_PERMISSIONS = {
  student: [],
  creator: [],
  institution_admin: [PERMISSIONS.APPROVE_CREATOR, PERMISSIONS.DELIST_CONTENT],
  super_admin: Object.values(PERMISSIONS),
};

function problem(status, title, detail) {
  return NextResponse.json({ type: `https://httpstatuses.com/${status}`, title, status, detail }, { status });
}

function normaliseRole(user) {
  if (user?.isSuperAdmin || user?.superAdmin || user?.role === 'superadmin') return 'super_admin';
  return user?.role || 'student';
}

async function loadAuthorisedUser(request) {
  const token = getAuthToken(request);
  if (!token) return { error: problem(401, 'Unauthorized', 'Authentication is required.') };
  const verification = await verifyDashboardToken(token, process.env.JWT_SECRET);
  if (!verification.valid) return { error: problem(401, 'Unauthorized', 'The session is invalid or expired.') };

  const payload = verification.payload;
  let user = payload;
  if (payload.sub && ObjectId.isValid(payload.sub)) {
    const db = await getDb();
    const stored = await db.collection('users').findOne({ _id: new ObjectId(payload.sub) });
    if (!stored) return { error: problem(401, 'Unauthorized', 'The account no longer exists.') };
    // Incrementing sessionVersion invalidates every older JWT after a role change.
    if (stored.sessionVersion !== undefined && payload.sessionVersion !== stored.sessionVersion) {
      return { error: problem(401, 'Unauthorized', 'This session was invalidated. Please sign in again.') };
    }
    user = { ...payload, ...stored, sub: payload.sub };
  }
  return { user, role: normaliseRole(user) };
}

export function withAuth(handler, allowedRoles = [], requiredPermission) {
  return async function authorisedHandler(request, context) {
    const auth = await loadAuthorisedUser(request);
    if (auth.error) return auth.error;
    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    const allowed = roles.length === 0 || roles.includes(auth.role);
    const hasPermission = !requiredPermission || (ROLE_PERMISSIONS[auth.role] || []).includes(requiredPermission);
    if (!allowed || !hasPermission) {
      auditLog({ event: 'rbac_denied', route: request.url, method: request.method, status: 403, actor: auth.user.sub, reason: requiredPermission || roles.join(',') });
      return problem(403, 'Forbidden', 'You do not have permission to perform this action.');
    }
    auditLog({ event: 'rbac_action', route: request.url, method: request.method, status: 200, actor: auth.user.sub });
    return handler(request, context, auth.user);
  };
}

export { ROLE_PERMISSIONS };
