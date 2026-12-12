import { NextResponse } from "next/server";
import {
  auditScopeFromUnit,
  getRequestScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import { canPerform } from "@/domain/rbac";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import {
  INVALID_IMAGE_MESSAGE,
  InvalidImageError,
  MAX_MULTIPART_REQUEST_BYTES,
  MAX_PHOTO_BYTES,
  PAYLOAD_TOO_LARGE_MESSAGE,
  PayloadTooLargeError,
  readBoundedRequestBuffer,
  validateAndProcessAssetPhoto,
} from "@/infrastructure/media/image-processor";
import {
  deleteAssetPhoto,
  readAssetPhoto,
  saveAssetPhoto,
} from "@/infrastructure/media/photo-storage";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";
import { consumeRateLimit } from "@/infrastructure/security/rate-limit";

const PHOTO_UPLOAD_LIMIT = 20;
const PHOTO_UPLOAD_WINDOW_MS = 60 * 1000;

const IMAGE_RESPONSE_HEADERS = {
  "Content-Type": "image/webp",
  "X-Content-Type-Options": "nosniff",
  "Content-Disposition": "inline",
  "Cache-Control": "private, max-age=300, must-revalidate",
} as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (
    !canPerform(auth.user.role, "ASSET_VIEW_ALL") &&
    !canPerform(auth.user.role, "ASSET_VIEW_OWN_UNIT")
  ) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const { id } = await context.params;
  const { filters } = await getRequestScope(prisma, auth.user);
  const asset = await prisma.asset.findFirst({
    where: { id, ...filters.assets },
    select: { photoStorageKey: true },
  });

  if (!asset?.photoStorageKey) {
    return scopeNotFoundResponse();
  }

  const photoBytes = await readAssetPhoto(asset.photoStorageKey);
  if (!photoBytes) {
    return scopeNotFoundResponse();
  }

  return new NextResponse(new Uint8Array(photoBytes), {
    status: 200,
    headers: IMAGE_RESPONSE_HEADERS,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, {
    permission: "ASSET_PHOTO_MANAGE",
    requireJson: false,
  });
  if (!auth.ok) return auth.response;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return NextResponse.json(
      { error: "Content-Type unggah foto harus multipart/form-data." },
      { status: 415 }
    );
  }

  const rate = consumeRateLimit(
    "asset_photo_upload",
    auth.user.id,
    PHOTO_UPLOAD_LIMIT,
    PHOTO_UPLOAD_WINDOW_MS
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Terlalu banyak unggahan foto dalam satu menit. Coba lagi sebentar lagi." },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  // Enforce strict size limit at request/stream level BEFORE buffering or decoding
  let boundedBody: Buffer;
  try {
    boundedBody = await readBoundedRequestBuffer(request, MAX_MULTIPART_REQUEST_BYTES);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: PAYLOAD_TOO_LARGE_MESSAGE }, { status: 413 });
    }
    return NextResponse.json({ error: INVALID_IMAGE_MESSAGE }, { status: 400 });
  }

  // Check asset existence & branch/KCP scope BEFORE processing the uploaded image
  const { id } = await context.params;
  const { filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.asset.findFirst({
    where: { id, ...filters.assets },
    include: { unit: { select: { id: true, parentUnitId: true } } },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }

  let fileBuffer: Buffer;
  try {
    const syntheticReq = new Request(request.url, {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Uint8Array(boundedBody),
    });
    const formData = await syntheticReq.formData();
    const entry = formData.get("photo");
    if (!(entry instanceof File)) {
      return NextResponse.json({ error: INVALID_IMAGE_MESSAGE }, { status: 400 });
    }
    if (entry.size > MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: PAYLOAD_TOO_LARGE_MESSAGE }, { status: 413 });
    }
    fileBuffer = Buffer.from(await entry.arrayBuffer());
  } catch {
    return NextResponse.json({ error: INVALID_IMAGE_MESSAGE }, { status: 400 });
  }

  let processed: Awaited<ReturnType<typeof validateAndProcessAssetPhoto>>;
  try {
    processed = await validateAndProcessAssetPhoto(fileBuffer);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    if (err instanceof InvalidImageError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: INVALID_IMAGE_MESSAGE }, { status: 400 });
  }

  const newKey = await saveAssetPhoto(processed.data);
  const now = new Date();
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const previousKey = existing.photoStorageKey;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.asset.update({
        where: { id: existing.id },
        data: {
          photoStorageKey: newKey,
          photoMimeType: processed.mimeType,
          photoUpdatedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action: "ASSET_PHOTO_UPDATED",
          entityType: "ASSET",
          entityId: existing.id,
          summary: previousKey
            ? `Foto aset ${existing.assetCode} diperbarui`
            : `Foto aset ${existing.assetCode} diunggah`,
          metadata: {
            photoMimeType: processed.mimeType,
            width: processed.width,
            height: processed.height,
            sizeBytes: processed.sizeBytes,
            replacedPrevious: Boolean(previousKey),
          },
          ipAddress: ip,
          ...auditScopeFromUnit(existing.unit),
        },
      });
    });
  } catch (err) {
    await deleteAssetPhoto(newKey);
    throw err;
  }

  // Delete replaced file after DB commit so no orphaned files accumulate in UPLOAD_DIR
  if (previousKey && previousKey !== newKey) {
    await deleteAssetPhoto(previousKey);
  }

  return NextResponse.json(
    {
      photo: {
        hasPhoto: true,
        photoUrl: `/api/assets/${existing.id}/photo?v=${now.getTime()}`,
        mimeType: processed.mimeType,
        width: processed.width,
        height: processed.height,
        sizeBytes: processed.sizeBytes,
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
