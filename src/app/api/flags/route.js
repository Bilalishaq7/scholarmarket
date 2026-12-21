import { NextResponse } from "next/server";
import { getFlag, listPublicFlags } from "@/lib/features/flags";
import { withApiHardening } from "@/lib/api/hardening";
import { logger } from "@/lib/logger";

export async function GET(request) {
  return withApiHardening(
    request,
    { route: "flags", rateLimit: { limit: 60, windowMs: 60_000 } },
    async (requestLogger) => {
      try {
        const flags = await listPublicFlags();
        const { searchParams } = new URL(request.url);
        const key = searchParams.get("key");
        if (!key) return NextResponse.json({ flags });
        const publicFlag = flags.find((flag) => flag.key === key);
        if (!publicFlag) return NextResponse.json({ flags: [] });
        const enabled = await getFlag(key, {
          walletAddress: searchParams.get("walletAddress") || undefined,
        });
        return NextResponse.json({ flags: [{ ...publicFlag, enabled }] });
      } catch (error) {
        (requestLogger || logger).error({ err: error }, "Failed to load feature flags");
        return NextResponse.json(
          { error: "Failed to load feature flags" },
          { status: 500 }
        );
      }
    }
  );
}
