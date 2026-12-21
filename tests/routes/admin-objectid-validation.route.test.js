import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockVerifyAdminAuth, mockGetDb, mockAuditLog, mockInvalidateCache } = vi.hoisted(() => ({
  mockVerifyAdminAuth: vi.fn(),
  mockGetDb: vi.fn(),
  mockAuditLog: vi.fn(),
  mockInvalidateCache: vi.fn(),
}));

vi.mock("@/lib/auth/adminAuth", () => ({
  verifyAdminAuth: mockVerifyAdminAuth,
}));

vi.mock("@/lib/mongodb", () => ({
  getDb: mockGetDb,
}));

vi.mock("@/lib/api/audit", () => ({
  auditLog: mockAuditLog,
}));

vi.mock("@/lib/cache/redis", () => ({
  invalidateMarketplaceCache: mockInvalidateCache,
}));

vi.mock("@/lib/api/hardening", () => ({
  withApiHardening: async (_req, _opts, handler) => handler(),
}));

vi.mock("@/lib/stellar/refundService", () => ({
  approveRefundOnChain: vi.fn(),
}));

vi.mock("@/lib/email/suspensionNotifier", () => ({
  sendSuspensionEmail: vi.fn(),
  sendReactivationEmail: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { POST as approveRefund } from "@/app/api/admin/refunds/approve/route";
import { POST as suspendUser } from "@/app/api/admin/users/suspend/route";
import { DELETE as deleteMaterial } from "@/app/api/admin/materials/[id]/route";
import { POST as flagMaterial } from "@/app/api/admin/materials/[id]/flag/route";
import { POST as restoreMaterial } from "@/app/api/admin/materials/[id]/restore/route";
import { POST as resolveModeration } from "@/app/api/admin/moderation/[reportId]/route";
import {
  GET as getPromoCode,
  PATCH as patchPromoCode,
  DELETE as deletePromoCode,
} from "@/app/api/admin/promo-codes/[id]/route";
import { GET as getAuditLogs } from "@/app/api/admin/audit/route";

const MALFORMED_IDS = ["not-an-objectid", "123456789012", "zzzzzzzzzzzzzzzzzzzzzzzz"];

describe("Admin routes ObjectId validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyAdminAuth.mockResolvedValue({
      authorized: true,
      user: {
        sub: "admin-1",
        role: "super_admin",
        isSuperAdmin: true,
        walletAddress: "GADMINWALLET",
      },
    });
  });

  it("POST /api/admin/refunds/approve returns 400 for malformed refundId without hitting DB or leaking BSON errors", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request("http://localhost:3000/api/admin/refunds/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refundId: badId }),
      });

      const res = await approveRefund(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Invalid refundId");
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("POST /api/admin/refunds/approve does not leak internal error messages on 500", async () => {
    mockGetDb.mockRejectedValueOnce(new Error("sensitive mongodb connection string"));

    const req = new Request("http://localhost:3000/api/admin/refunds/approve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refundId: "507f1f77bcf86cd799439011" }),
    });

    const res = await approveRefund(req);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Server error");
    expect(body.error).not.toContain("sensitive");
  });

  it("POST /api/admin/users/suspend returns 400 for malformed userId (including 12-char non-hex)", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request("http://localhost:3000/api/admin/users/suspend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: badId, action: "suspend", reason: "policy" }),
      });

      const res = await suspendUser(req);
      expect(res.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("DELETE /api/admin/materials/[id] returns 400 for malformed material id", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request(`http://localhost:3000/api/admin/materials/${badId}`, {
        method: "DELETE",
      });

      const res = await deleteMaterial(req, { params: Promise.resolve({ id: badId }) });
      expect(res.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("POST /api/admin/materials/[id]/flag returns 400 for malformed material id", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request(`http://localhost:3000/api/admin/materials/${badId}/flag`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "spam" }),
      });

      const res = await flagMaterial(req, { params: Promise.resolve({ id: badId }) });
      expect(res.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("POST /api/admin/materials/[id]/restore returns 400 for malformed material id", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request(`http://localhost:3000/api/admin/materials/${badId}/restore`, {
        method: "POST",
      });

      const res = await restoreMaterial(req, { params: Promise.resolve({ id: badId }) });
      expect(res.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("POST /api/admin/moderation/[reportId] returns 400 for malformed reportId", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request(`http://localhost:3000/api/admin/moderation/${badId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "dismiss" }),
      });

      const res = await resolveModeration(req, { params: Promise.resolve({ reportId: badId }) });
      expect(res.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("GET/PATCH/DELETE /api/admin/promo-codes/[id] return 400 for malformed promo id", async () => {
    for (const badId of MALFORMED_IDS) {
      const getRes = await getPromoCode(
        new Request(`http://localhost:3000/api/admin/promo-codes/${badId}`),
        { params: Promise.resolve({ id: badId }) }
      );
      expect(getRes.status).toBe(400);

      const patchRes = await patchPromoCode(
        new Request(`http://localhost:3000/api/admin/promo-codes/${badId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ active: false }),
        }),
        { params: Promise.resolve({ id: badId }) }
      );
      expect(patchRes.status).toBe(400);

      const delRes = await deletePromoCode(
        new Request(`http://localhost:3000/api/admin/promo-codes/${badId}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: badId }) }
      );
      expect(delRes.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("GET /api/admin/audit returns 400 for malformed cursor", async () => {
    for (const badId of MALFORMED_IDS) {
      const req = new Request(
        `http://localhost:3000/api/admin/audit?cursor=${encodeURIComponent(badId)}`
      );

      const res = await getAuditLogs(req);
      expect(res.status).toBe(400);
    }
    expect(mockGetDb).not.toHaveBeenCalled();
  });
});
