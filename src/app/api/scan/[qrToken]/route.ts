import { NextResponse } from "next/server";
import { resolveAssetScan } from "@/application/scan/scan-service";
import {
  extractSessionTokenFromRequest,
  resolveSessionUser,
} from "@/infrastructure/auth/session";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { getClientIp } from "@/infrastructure/security/client-ip";
import { consumeRateLimit } from "@/infrastructure/security/rate-limit";

const PUBLIC_SCAN_LIMIT = 30;
const PUBLIC_SCAN_WINDOW_MS = 60 * 1000;
const NOT_FOUND_BODY = { error: "Data aset tidak ditemukan." };
const MIN_NOT_FOUND_MS = 25;

async function ensureMinimumElapsed(startedAt: number, minMs: number): Promise<void> {
  const remaining = minMs - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ qrToken: string }> }
) {
  const startedAt = Date.now();
  const env = getEnv();
  const clientIp = getClientIp(request.headers, env.TRUST_PROXY);

  const rawSessionToken = extractSessionTokenFromRequest(request);
  const user = await resolveSessionUser(prisma, rawSessionToken);

  // Enforce strict 30 req/min/IP rate limit on public (unauthenticated) scans
  if (!user) {
    const rate = consumeRateLimit(
      "public_scan",
      clientIp,
      PUBLIC_SCAN_LIMIT,
      PUBLIC_SCAN_WINDOW_MS
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan pemindaian. Silakan tunggu sebentar." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rate.retryAfterSeconds),
            "Cache-Control": "no-store",
          },
        }
      );
    }
  }

  const { qrToken } = await context.params;
  const result = await resolveAssetScan(prisma, qrToken, user);

  if (!result.found) {
    // Identical status, body, and minimum floor latency for invalid format vs non-existent token
    await ensureMinimumElapsed(startedAt, MIN_NOT_FOUND_MS);
    return NextResponse.json(NOT_FOUND_BODY, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json(
    { mode: result.mode, asset: result.asset },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
