export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getUserFromCookie } from "@/lib/api/auth";
import { verifyWalletAddressMatch } from "@/lib/stellar/checkoutService";
import { getDb } from "@/lib/mongodb";
import logger from "@/lib/logger";

/**
 * Extract refresh token from request cookies.
 */
function getRefreshTokenFromCookie(request) {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)refresh_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * POST /api/checkout/verify
 *
 * Verifies that the wallet address in the signed transaction payload matches
 * the address stored in the user's JWT session.  Blocks submission and
 * returns a 403 if the addresses differ, defending against address-spoofing.
 *
 * Body:
 *   { payloadAddress: string }   — Stellar G-address extracted from the signed payload
 *
 * Session state persists server-side in Redis keyed by refresh token;
 * repeated mismatches clear the session and revoke the refresh token.
 */
export async function POST(req) {
  try {
    const user = await getUserFromCookie(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const { payloadAddress } = body;

    if (!payloadAddress || typeof payloadAddress !== "string") {
      return NextResponse.json(
        { error: "Missing payloadAddress in request body" },
        { status: 400 },
      );
    }

    const sessionAddress =
      user.walletAddress || user.address || user.publicKey || "";

    if (!sessionAddress) {
      logger.warn(
        { userId: user.id },
        "Checkout verify: session has no wallet address",
      );
      return NextResponse.json(
        { error: "Session wallet address not found" },
        { status: 400 },
      );
    }

    // Extract refresh token to use as session identifier for counter persistence
    const refreshToken = getRefreshTokenFromCookie(req);
    const sessionId = refreshToken || user.sub || user.id;

    // Verify wallet address; counter persists in Redis keyed by sessionId
    const result = await verifyWalletAddressMatch({
      sessionAddress,
      payloadAddress,
      sessionId,
    });

    if (!result.valid) {
      logger.warn(
        {
          sessionAddress,
          payloadAddress,
          warnings: result.warnings,
          clearSession: result.clearSession,
        },
        "Checkout verify: wallet address mismatch blocked submission",
      );

      if (result.clearSession) {
        // Session exceeded warning threshold: revoke refresh token and clear cookies
        const response = NextResponse.json(
          {
            error:
              "Wallet address mismatch — session cleared due to repeated violations",
            clearSession: true,
          },
          { status: 403 },
        );

        // Clear auth cookies
        response.cookies.set("auth_token", "", {
          maxAge: 0,
          path: "/",
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "strict",
        });

        response.cookies.set("refresh_token", "", {
          maxAge: 0,
          path: "/api/auth/refresh",
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "strict",
        });

        // Revoke the refresh token in the database
        if (refreshToken) {
          try {
            const db = await getDb();
            await db
              .collection("refresh_tokens")
              .deleteMany({ token: refreshToken });
          } catch (dbErr) {
            logger.error(
              { err: dbErr.message },
              "Failed to revoke refresh token",
            );
          }
        }

        return response;
      }

      return NextResponse.json(
        {
          error:
            "Wallet address in signed payload does not match session wallet",
          reason: result.reason,
          warnings: result.warnings,
        },
        { status: 403 },
      );
    }

    return NextResponse.json(
      { valid: true, address: sessionAddress },
      { status: 200 },
    );
  } catch (err) {
    logger.error({ err: err.message }, "POST /api/checkout/verify error");
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
