// Routes intentionally covered by the proxy's global API hardening boundary.
// Keeping this inventory explicit prevents newly exposed handlers from being missed.
export const HARDENED_API_ROUTES = new Set([
  "admin/audit", "admin/disputes", "admin/flags", "admin/promo-codes", "admin/promo-codes/[id]",
  "admin/refunds/approve", "admin/users/suspend", "admin/verification", "admin/webhooks/replay",
  "auth/logout", "bundles/[id]", "checkout/build-xdr", "checkout/refund", "checkout/verify",
  "creator/analytics", "creator/analytics/export", "download", "entitlements", "entitlements/batch",
  "flags", "health/live", "indexer", "materials/[id]/access", "materials/[id]/publish", "materials/access",
  "reviews/report", "transactions/history", "upload", "verification/student",
]);
