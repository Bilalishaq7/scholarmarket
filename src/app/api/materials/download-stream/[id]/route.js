export const dynamic = "force-dynamic";

import { getDb } from "@/lib/mongodb";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { withApiHardening } from "@/lib/api/hardening";
import { auditLog } from "@/lib/api/audit";
import { verifyEntitlement } from "@/lib/entitlement";
import { normalizeBuyerAddress } from "@/lib/purchases/access";
import { resolveRevisionCid, withRevisionHistory } from "@/lib/materials/revisions";
import { retrieveFileWithFallback, calculateSHA256 } from "@/services/ipfsManager";
import { logger } from "@/lib/logger";

/**
 * Streaming download endpoint with IPFS gateway fallback and hash verification.
 * 
 * Features:
 * - Multi-gateway fallback with health checks
 * - SHA-256 content hash verification
 * - Automatic retry on timeout (5s per gateway)
 * - Rejects corrupted files before streaming
 */
export async function GET(req, { params }) {
  return withApiHardening(
    req,
    { route: "material-download-stream", rateLimit: { limit: 60, windowMs: 60_000 } },
    async () => {
      try {
        const { id } = await params;
        if (!id || !ObjectId.isValid(id)) {
          auditLog({
            event: "download_invalid_id",
            route: "material-download-stream",
            method: "GET",
            status: 400,
            materialId: id,
          });
          return NextResponse.json({ error: "Invalid material ID" }, { status: 400 });
        }

        const user = await getUserFromCookie(req);
        if (!user) {
          auditLog({
            event: "download_auth_failed",
            route: "material-download-stream",
            method: "GET",
            status: 401,
          });
          return NextResponse.json({ error: "Authentication required" }, { status: 401 });
        }

        const userAddress = normalizeBuyerAddress(user.walletAddress || user.address || user.id);
        if (!userAddress) {
          auditLog({
            event: "download_no_address",
            route: "material-download-stream",
            method: "GET",
            status: 400,
            actor: user.sub,
          });
          return NextResponse.json(
            { error: "No wallet address on account" },
            { status: 400 }
          );
        }

        const db = await getDb();
        const material = await db
          .collection("materials")
          .findOne({ _id: new ObjectId(id) });

        if (!material) {
          auditLog({
            event: "download_not_found",
            route: "material-download-stream",
            method: "GET",
            status: 404,
            materialId: id,
          });
          return NextResponse.json({ error: "Material not found" }, { status: 404 });
        }

        const isOwner =
          normalizeBuyerAddress(material.userAddress) === userAddress ||
          normalizeBuyerAddress(material.ownerAddress) === userAddress;

        let hasAccess = isOwner;
        let accessSource = "owner";

        if (!hasAccess) {
          const price = Number(material.price || 0);
          if (!material.deletedAt && price <= 0 && material.visibility === "public") {
            hasAccess = true;
            accessSource = "free-public";
          } else {
            const entitlement = await verifyEntitlement(id, userAddress);
            hasAccess = entitlement.hasAccess;
            accessSource = entitlement.source;
          }
        }

        if (!hasAccess) {
          auditLog({
            event: "download_access_denied",
            route: "material-download-stream",
            method: "GET",
            status: 403,
            actor: user.sub,
            walletAddress: userAddress,
            materialId: id,
          });
          return NextResponse.json(
            { error: "Access denied. You do not have permission to access this material." },
            { status: 403 }
          );
        }

        const revisionSelector = new URL(req.url).searchParams.get("revision") || undefined;
        const resolved = resolveRevisionCid(material, revisionSelector);
        const cid = resolved?.cid || "";
        if (!cid) {
          auditLog({
            event: "download_no_file",
            route: "material-download-stream",
            method: "GET",
            status: 404,
            actor: user.sub,
            materialId: id,
          });
          return NextResponse.json(
            {
              error: revisionSelector
                ? "Revision not found"
                : "Material has no associated file",
            },
            { status: 404 }
          );
        }

        // Fetch file with fallback and timeout handling
        let fileBuffer;
        try {
          const expectedHash = material.contentHash || material.sha256Hash;
          fileBuffer = await retrieveFileWithFallback(cid, expectedHash);
        } catch (error) {
          logger.error("[Download] File retrieval failed", {
            cid,
            materialId: id,
            error: error.message,
          });

          auditLog({
            event: "download_ipfs_error",
            route: "material-download-stream",
            method: "GET",
            status: 503,
            actor: user.sub,
            materialId: id,
            reason: `IPFS retrieval failed: ${error.message}`,
          });

          return NextResponse.json(
            {
              error: "Failed to retrieve file from distributed storage. Please try again later.",
            },
            { status: 503 }
          );
        }

        // Verify file integrity if hash is stored
        if (material.contentHash || material.sha256Hash) {
          const expectedHash = material.contentHash || material.sha256Hash;
          const actualHash = calculateSHA256(fileBuffer);

          if (actualHash !== expectedHash) {
            logger.error("[Download] Content hash mismatch", {
              cid,
              materialId: id,
              expectedHash,
              actualHash,
            });

            auditLog({
              event: "download_hash_mismatch",
              route: "material-download-stream",
              method: "GET",
              status: 422,
              actor: user.sub,
              materialId: id,
              reason: "Content integrity verification failed",
            });

            return NextResponse.json(
              {
                error: "File integrity verification failed. The file may be corrupted.",
              },
              { status: 422 }
            );
          }
        }

        auditLog({
          event: "download_granted",
          route: "material-download-stream",
          method: "GET",
          status: 200,
          actor: user.sub,
          walletAddress: userAddress,
          materialId: id,
        });

        // Stream file to client
        return new NextResponse(fileBuffer, {
          status: 200,
          headers: {
            "Content-Type": material.contentType || "application/octet-stream",
            "Content-Length": fileBuffer.length,
            "Content-Disposition": `attachment; filename="${encodeURIComponent(
              material.fileName || material.title || id
            )}"`,
            "Cache-Control": "private, max-age=3600",
            "X-Access-Source": accessSource,
            "X-Revision": resolved.revision || "current",
          },
        });
      } catch (err) {
        logger.error("[Download] Stream handler error", {
          error: err.message,
          stack: err.stack,
        });

        auditLog({
          event: "download_error",
          route: "material-download-stream",
          method: "GET",
          status: 500,
          reason: err?.message,
        });

        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
      }
    }
  );
}
