import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ObjectId } from "mongodb";
import { StrKey } from "@stellar/stellar-sdk";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getUserFromCookie: vi.fn(),
  auditLog: vi.fn(),
  publishWithFollowers: vi.fn(),
  invalidateMarketplaceCache: vi.fn(),
}));

vi.mock("@/lib/mongodb", () => ({ getDb: mocks.getDb }));
vi.mock("@/lib/api/auth", () => ({ getUserFromCookie: mocks.getUserFromCookie }));
vi.mock("@/lib/api/audit", () => ({ auditLog: mocks.auditLog }));
vi.mock("@/lib/backend/creatorFollows", () => ({
  publishWithFollowers: mocks.publishWithFollowers,
}));
vi.mock("@/lib/cache/redis", () => ({
  invalidateMarketplaceCache: mocks.invalidateMarketplaceCache,
}));

import { GET, POST } from "@/app/api/materials/[id]/publish/route";
import { resetRateLimits } from "@/lib/api/rateLimit";

const REGISTRY_CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 1));
const OTHER_CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 2));
const PUBLIC_KEY_ADDRESS = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3));

function createReadyMaterial(id = new ObjectId(), owner = PUBLIC_KEY_ADDRESS) {
  return {
    _id: id,
    userAddress: owner,
    title: "Soroban Smart Contracts 101",
    storageKey: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
    quarantineState: "clean",
    status: "draft",
    deletedAt: null,
  };
}

function createMockDb(material) {
  const findOne = vi.fn().mockResolvedValue(material);
  return {
    collection: vi.fn((name) => {
      if (name === "materials") return { findOne };
      throw new Error(`Unexpected collection: ${name}`);
    }),
  };
}

function makePostRequest(id, body, headers = {}) {
  const init = {
    method: "POST",
    headers: { ...headers },
  };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new Request(`http://localhost:3000/api/materials/${id}/publish`, init);
}

describe("POST /api/materials/[id]/publish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimits();
    vi.stubEnv("NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID", REGISTRY_CONTRACT_ID);
    mocks.getUserFromCookie.mockResolvedValue({
      sub: "user-1",
      walletAddress: PUBLIC_KEY_ADDRESS,
    });
    mocks.publishWithFollowers.mockResolvedValue(true);
    mocks.invalidateMarketplaceCache.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("publishes and persists contractId when it is a valid Soroban contract matching the configured registry", async () => {
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    const res = await POST(makePostRequest(id, { contractId: `  ${REGISTRY_CONTRACT_ID}  ` }), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(await res.json()).toMatchObject({ success: true, status: "published" });
    expect(mocks.publishWithFollowers).toHaveBeenCalledWith(
      expect.anything(),
      material,
      expect.objectContaining({
        status: "published",
        contractId: REGISTRY_CONTRACT_ID,
      })
    );
  });

  it("publishes without contractId when body.contractId is omitted", async () => {
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    const res = await POST(makePostRequest(id), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(200);
    const updatePayload = mocks.publishWithFollowers.mock.calls[0][2];
    expect(updatePayload.contractId).toBeUndefined();
  });

  it.each([
    ["arbitrary string", "not-a-valid-contract"],
    ["Stellar G-address instead of C-contract", PUBLIC_KEY_ADDRESS],
    ["empty string", "   "],
    ["non-string value", 12345],
  ])("returns 400 when contractId is invalid (%s)", async (_label, contractId) => {
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    const res = await POST(makePostRequest(id, { contractId }), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid Soroban contract ID" });
    expect(mocks.publishWithFollowers).not.toHaveBeenCalled();
  });

  it("returns 400 when contractId is a valid contract address but does not match NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID", async () => {
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    const res = await POST(makePostRequest(id, { contractId: OTHER_CONTRACT_ID }), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Contract ID does not match the configured material registry",
    });
    expect(mocks.publishWithFollowers).not.toHaveBeenCalled();
  });

  it("returns 400 when contractId is supplied but NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID", "");
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    const res = await POST(makePostRequest(id, { contractId: REGISTRY_CONTRACT_ID }), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Contract ID does not match the configured material registry",
    });
    expect(mocks.publishWithFollowers).not.toHaveBeenCalled();
  });

  it("wraps POST in withApiHardening and enforces rate limits", async () => {
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    for (let i = 0; i < 20; i++) {
      const res = await POST(
        makePostRequest(id, undefined, { "x-forwarded-for": "198.51.100.42" }),
        { params: Promise.resolve({ id }) }
      );
      expect(res.status).toBe(200);
    }

    const blocked = await POST(
      makePostRequest(id, undefined, { "x-forwarded-for": "198.51.100.42" }),
      { params: Promise.resolve({ id }) }
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(blocked.headers.get("x-request-id")).toBeTruthy();
  });

  it("wraps GET in withApiHardening and attaches x-request-id", async () => {
    const material = createReadyMaterial();
    const id = material._id.toHexString();
    mocks.getDb.mockResolvedValue(createMockDb(material));

    const res = await GET(new Request(`http://localhost:3000/api/materials/${id}/publish`), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(await res.json()).toMatchObject({ canPublish: true, isOwner: true });
  });
});
