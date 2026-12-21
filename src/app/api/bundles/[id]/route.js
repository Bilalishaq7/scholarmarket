import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { parseObjectId } from "@/lib/api/validation";

const HIDDEN_VISIBILITIES = new Set(["private", "delisted", "draft"]);

function isPublishableMaterial(material) {
  if (!material) return false;
  if (material.deletedAt != null) return false;
  if (material.published === false || material.status === "unpublished" || material.status === "draft") {
    return false;
  }
  if (material.visibility && HIDDEN_VISIBILITIES.has(String(material.visibility).toLowerCase())) {
    return false;
  }
  return true;
}

export async function GET(_request, { params }) {
  const id = (await params).id;
  const db = await getDb();
  const bundleObjectId = parseObjectId(id);
  const bundle = await db.collection("bundles").findOne({ _id: bundleObjectId ?? id });
  if (!bundle) {
    return NextResponse.json({ error: "Bundle not found" }, { status: 404 });
  }

  const materialObjectIds = (bundle.materialIds || [])
    .map((value) => parseObjectId(value))
    .filter(Boolean);

  const rawMaterials =
    materialObjectIds.length > 0
      ? await db
          .collection("materials")
          .find({
            _id: { $in: materialObjectIds },
            deletedAt: null,
            visibility: { $nin: Array.from(HIDDEN_VISIBILITIES) },
          })
          .toArray()
      : [];

  const materials = rawMaterials.filter(isPublishableMaterial);
  const total = materials.reduce((sum, material) => sum + Number(material.price || 0), 0);
  const effectivePrice = bundle.price === undefined || bundle.price === null ? total : Number(bundle.price);
  const savings = Number.isFinite(effectivePrice) ? Math.max(0, total - effectivePrice) : 0;

  return NextResponse.json({
    ...bundle,
    id: String(bundle._id),
    materials,
    total,
    savings,
  });
}
