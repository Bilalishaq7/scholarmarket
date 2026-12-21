import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { auditLog } from "@/lib/api/audit";
import { clearFlagCache } from "@/lib/features/flags";
import { withAuth, PERMISSIONS } from "@/lib/middleware/rbac";

export const GET = withAuth(async () => {
  const db = await getDb();
  const flags = await db.collection("feature_flags").find({}).project({ _id: 0 }).toArray();
  return NextResponse.json({ flags });
}, ["institution_admin", "super_admin"]);

export const PATCH = withAuth(async (request, _context, user) => {
  const body = await request.json();
  const key = typeof body.key === "string" ? body.key.trim() : "";
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(key)) return NextResponse.json({ error: "Valid flag key is required" }, { status: 400 });
  const update = {
    enabled: Boolean(body.enabled),
    rolloutPercent: Math.max(0, Math.min(100, Number(body.rolloutPercent || 0))),
    allowlist: Array.isArray(body.allowlist) ? body.allowlist.filter((value) => typeof value === "string").slice(0, 1000) : [],
    public: Boolean(body.public),
    updatedAt: new Date(),
  };
  const db = await getDb();
  await db.collection("feature_flags").updateOne({ key }, { $set: { key, ...update } }, { upsert: true });
  clearFlagCache();
  auditLog({ event: "feature_flag_updated", route: "admin/flags", method: "PATCH", status: 200, actor: user?.sub, target: key, payloadDiff: update });
  return NextResponse.json({ key, ...update });
}, ["super_admin"], PERMISSIONS.MANAGE_USERS);
