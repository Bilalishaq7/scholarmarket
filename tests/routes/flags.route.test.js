import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockGetDb } = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
}));

vi.mock("@/lib/mongodb", () => ({
  getDb: mockGetDb,
}));

import { GET } from "@/app/api/flags/route";
import { clearFlagCache } from "@/lib/features/flags";
import { resetRateLimits } from "@/lib/api/rateLimit";

function createMockDb({ flags = [], findOneImpl } = {}) {
  const toArray = vi.fn().mockResolvedValue(flags);
  const project = vi.fn().mockReturnValue({ toArray });
  const find = vi.fn().mockReturnValue({ project });
  const findOne = vi.fn(
    findOneImpl || (async ({ key }) => flags.find((flag) => flag.key === key) || null)
  );

  return {
    collection: vi.fn(() => ({ find, findOne })),
  };
}

describe("GET /api/flags", () => {
  beforeEach(() => {
    clearFlagCache();
    resetRateLimits();
    vi.clearAllMocks();
  });

  it("evaluates an enabled flag without rolloutPercent as true for anonymous visitors", async () => {
    mockGetDb.mockResolvedValue(
      createMockDb({
        flags: [{ key: "public_banner", enabled: true, public: true }],
      })
    );

    const res = await GET(new Request("http://localhost:3000/api/flags?key=public_banner"));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(await res.json()).toEqual({
      flags: [{ key: "public_banner", enabled: true, public: true }],
    });
  });

  it("returns a clean 500 JSON error when the database fails", async () => {
    mockGetDb.mockRejectedValue(new Error("Mongo connection failed"));

    const res = await GET(new Request("http://localhost:3000/api/flags"));
    expect(res.status).toBe(500);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(await res.json()).toEqual({ error: "Failed to load feature flags" });
  });

  it("enforces rate limiting via withApiHardening", async () => {
    mockGetDb.mockResolvedValue(createMockDb({ flags: [] }));

    for (let i = 0; i < 60; i++) {
      const res = await GET(
        new Request("http://localhost:3000/api/flags", {
          headers: { "x-forwarded-for": "203.0.113.10" },
        })
      );
      expect(res.status).toBe(200);
    }

    const limited = await GET(
      new Request("http://localhost:3000/api/flags", {
        headers: { "x-forwarded-for": "203.0.113.10" },
      })
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    expect(limited.headers.get("x-request-id")).toBeTruthy();
  });
});
