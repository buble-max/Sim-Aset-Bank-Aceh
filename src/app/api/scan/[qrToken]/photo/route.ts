import { NextResponse } from "next/server";
import {
  extractSessionTokenFromRequest,
  resolveSessionUser,
} from "@/infrastructure/auth/session";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { readAssetPhoto } from "@/infrastructure/media/photo-storage";
import { isValidQrTokenFormat } from "@/infrastructure/qr/qr-service";
import { getClientIp } from "@/infrastructure/security/client-ip";
import { consumeRateLimit } from "@/infrastructure/security/rate-limit";

const PUBLIC_SCAN_LIMIT = 30;
const PUBLIC_SCAN_WINDOW_MS = 60 * 1000;
const NOT_FOUND_BODY = { error: "Foto aset tidak ditemukan." };
const MIN_NOT_FOUND_MS = 25;

async function ensureMinimumElapsed(startedAt: number, minMs: number): Promise<void> {
  const remaining = minMs - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

async function identicalNotFound(startedAt: number): Promise<NextResponse> {
  await ensureMinimumElapsed(startedAt, MIN_NOT_FOUND_MS);
  return NextResponse.json(NOT_FOUND_BODY, {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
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

  // Enforce the exact same 30 req/min/IP rate limit as /api/scan/[qrToken]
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
  if (!isValidQrTokenFormat(qrToken)) {
    return identicalNotFound(startedAt);
  }

  const asset = await prisma.asset.findUnique({
    where: { qrToken },
    select: { photoStorageKey: true },
  });

  if (!asset?.photoStorageKey) {
    return identicalNotFound(startedAt);
  }

  const photoBytes = await readAssetPhoto(asset.photoStorageKey);
  if (!photoBytes) {
    return identicalNotFound(startedAt);
  }

  return new NextResponse(new Uint8Array(photoBytes), {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=300, must-revalidate",
    },
  });
}
