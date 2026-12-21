import { describe, it, expect, beforeEach, vi } from "vitest";
import { ObjectId } from "mongodb";

const { mockGetDb } = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
}));

vi.mock("@/lib/mongodb", () => ({
  getDb: mockGetDb,
}));

import { GET } from "@/app/api/bundles/[id]/route";

function createMockDb({ bundle = null, materials = [] } = {}) {
  const bundlesFindOne = vi.fn().mockResolvedValue(bundle);
  const materialsToArray = vi.fn().mockResolvedValue(materials);
  const materialsFind = vi.fn().mockReturnValue({ toArray: materialsToArray });

  const db = {
    collection: vi.fn((name) => {
      if (name === "bundles") return { findOne: bundlesFindOne };
      if (name === "materials") return { find: materialsFind };
      throw new Error(`Unexpected collection: ${name}`);
    }),
  };

  return { db, bundlesFindOne, materialsFind, materialsToArray };
}

describe("GET /api/bundles/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 404 for an unknown bundle ObjectId", async () => {
    const unknownId = new ObjectId().toHexString();
    const { db, bundlesFindOne } = createMockDb({ bundle: null });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request(`http://localhost:3000/api/bundles/${unknownId}`), {
      params: Promise.resolve({ id: unknownId }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Bundle not found" });
    expect(bundlesFindOne).toHaveBeenCalledWith({ _id: new ObjectId(unknownId) });
  });

  it("returns 404 for an unknown non-ObjectId string bundle id", async () => {
    const { db, bundlesFindOne } = createMockDb({ bundle: null });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request("http://localhost:3000/api/bundles/nonexistent-slug"), {
      params: Promise.resolve({ id: "nonexistent-slug" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Bundle not found" });
    expect(bundlesFindOne).toHaveBeenCalledWith({ _id: "nonexistent-slug" });
  });

  it("returns bundle details, materials list, total, and positive discount savings without requiring auth", async () => {
    const bundleId = new ObjectId();
    const mat1Id = new ObjectId();
    const mat2Id = new ObjectId();

    const bundle = {
      _id: bundleId,
      name: "Linear Algebra Starter Pack",
      price: 35,
      materialIds: [mat1Id.toHexString(), mat2Id.toHexString(), "not-a-valid-object-id"],
    };
    const materials = [
      { _id: mat1Id, title: "Vectors & Matrices", price: 25, visibility: "public", deletedAt: null },
      { _id: mat2Id, title: "Eigenvalues Workbook", price: 30, visibility: "public", deletedAt: null },
    ];

    const { db, materialsFind } = createMockDb({ bundle, materials });
    mockGetDb.mockResolvedValue(db);

    // Public storefront endpoint: no auth cookie or Authorization header needed
    const res = await GET(new Request(`http://localhost:3000/api/bundles/${bundleId.toHexString()}`), {
      params: Promise.resolve({ id: bundleId.toHexString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(bundleId.toHexString());
    expect(body.name).toBe("Linear Algebra Starter Pack");
    expect(body.materials).toHaveLength(2);
    expect(body.materials.map((m) => m.title)).toEqual([
      "Vectors & Matrices",
      "Eigenvalues Workbook",
    ]);
    expect(body.total).toBe(55);
    expect(body.savings).toBe(20);

    // Invalid ObjectId entries in materialIds are ignored before querying MongoDB
    expect(materialsFind).toHaveBeenCalledWith({
      _id: { $in: [mat1Id, mat2Id] },
      deletedAt: null,
      visibility: { $nin: ["private", "delisted", "draft"] },
    });
  });

  it("clamps savings to 0 when bundle price exceeds combined material total", async () => {
    const bundleId = new ObjectId();
    const matId = new ObjectId();
    const { db } = createMockDb({
      bundle: {
        _id: bundleId,
        name: "Overpriced Bundle",
        price: 100,
        materialIds: [matId.toHexString()],
      },
      materials: [{ _id: matId, title: "Notes", price: 40, visibility: "public", deletedAt: null }],
    });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request(`http://localhost:3000/api/bundles/${bundleId.toHexString()}`), {
      params: Promise.resolve({ id: bundleId.toHexString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(40);
    expect(body.savings).toBe(0);
  });

  it("computes full savings when bundle price is 0 (free bundle)", async () => {
    const bundleId = new ObjectId();
    const matId = new ObjectId();
    const { db } = createMockDb({
      bundle: {
        _id: bundleId,
        name: "Free Promotional Bundle",
        price: 0,
        materialIds: [matId.toHexString()],
      },
      materials: [{ _id: matId, title: "Study Guide", price: 25, visibility: "public", deletedAt: null }],
    });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request(`http://localhost:3000/api/bundles/${bundleId.toHexString()}`), {
      params: Promise.resolve({ id: bundleId.toHexString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(25);
    expect(body.savings).toBe(25);
  });

  it("defaults savings to 0 when bundle price is missing", async () => {
    const bundleId = new ObjectId();
    const matId = new ObjectId();
    const { db } = createMockDb({
      bundle: {
        _id: bundleId,
        name: "Unpriced Bundle",
        materialIds: [matId.toHexString()],
      },
      materials: [{ _id: matId, title: "Guide", price: 15, visibility: "public", deletedAt: null }],
    });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request(`http://localhost:3000/api/bundles/${bundleId.toHexString()}`), {
      params: Promise.resolve({ id: bundleId.toHexString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(15);
    expect(body.savings).toBe(0);
  });

  it("excludes soft-deleted and unpublished/private/delisted materials from results and pricing", async () => {
    const bundleId = new ObjectId();
    const publicId = new ObjectId();
    const deletedId = new ObjectId();
    const privateId = new ObjectId();
    const delistedId = new ObjectId();
    const unpublishedId = new ObjectId();

    const { db } = createMockDb({
      bundle: {
        _id: bundleId,
        name: "Mixed Bundle",
        price: 15,
        materialIds: [
          publicId.toHexString(),
          deletedId.toHexString(),
          privateId.toHexString(),
          delistedId.toHexString(),
          unpublishedId.toHexString(),
        ],
      },
      // Simulate raw DB returning all docs to verify defensive filtering as well
      materials: [
        { _id: publicId, title: "Published Course", price: 30, visibility: "public", deletedAt: null },
        { _id: deletedId, title: "Deleted Course", price: 50, visibility: "public", deletedAt: new Date() },
        { _id: privateId, title: "Private Draft", price: 40, visibility: "private", deletedAt: null },
        { _id: delistedId, title: "Delisted Course", price: 20, visibility: "delisted", deletedAt: null },
        { _id: unpublishedId, title: "Unpublished Course", price: 25, published: false, deletedAt: null },
      ],
    });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request(`http://localhost:3000/api/bundles/${bundleId.toHexString()}`), {
      params: Promise.resolve({ id: bundleId.toHexString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.materials).toHaveLength(1);
    expect(body.materials[0].title).toBe("Published Course");
    expect(body.total).toBe(30);
    expect(body.savings).toBe(15);
  });

  it("handles bundles with empty or missing materialIds without querying materials", async () => {
    const bundleId = new ObjectId();
    const { db, materialsFind } = createMockDb({
      bundle: {
        _id: bundleId,
        name: "Empty Bundle",
        price: 10,
        materialIds: [],
      },
    });
    mockGetDb.mockResolvedValue(db);

    const res = await GET(new Request(`http://localhost:3000/api/bundles/${bundleId.toHexString()}`), {
      params: Promise.resolve({ id: bundleId.toHexString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.materials).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.savings).toBe(0);
    expect(materialsFind).not.toHaveBeenCalled();
  });
});
