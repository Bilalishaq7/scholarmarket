/**
 * DEPRECATED shim (#300): single canonical error module.
 *
 * All RFC 7807 problem+json construction now lives in
 * `src/lib/api/errorResponse.js`. This file keeps the historical
 * `problemResponse` / typed-helper export surface so existing imports keep
 * working, but every path below delegates to the canonical module, so there
 * is exactly one implementation of the error body shape. New code should
 * import from `@/lib/api/errorResponse` directly; this shim can be deleted
 * once the remaining imports are migrated.
 */
import { errorResponse } from '@/lib/api/errorResponse.js';

export function problemResponse({
  status = 500,
  title,
  detail = '',
  type = 'about:blank',
  instance,
  errors = [],
} = {}) {
  return errorResponse({ status, title, detail, type, instance, errors });
}

function problem(status, detail, errors = [], instance) {
  return errorResponse({ status, detail, instance, errors });
}

export const badRequest = (detail = 'Bad Request', errors = [], instance) =>
  problem(400, detail, errors, instance);
export const unauthorized = (detail = 'Unauthorized', errors = [], instance) =>
  problem(401, detail, errors, instance);
export const forbidden = (detail = 'Forbidden', errors = [], instance) =>
  problem(403, detail, errors, instance);
export const notFound = (detail = 'Not Found', errors = [], instance) =>
  problem(404, detail, errors, instance);
export const conflict = (detail = 'Conflict', errors = [], instance) =>
  problem(409, detail, errors, instance);
export const tooManyRequests = (detail = 'Too Many Requests', errors = [], instance) =>
  problem(429, detail, errors, instance);
