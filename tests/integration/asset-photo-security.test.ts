import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { UnitType, UserRole } from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { hashPassword } from "@/infrastructure/auth/password";
import { resetEnvCache } from "@/infrastructure/config/env";
import { resetRateLimitStore } from "@/infrastructure/security/rate-limit";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

function buildMultipartPhotoRequest(
  reqPath: string,
  fileBytes: Uint8Array,
  filename: string,
  mimeType: string,
  options: { cookieToken?: string; origin?: string | null; extraHeaders?: Record<string, string> } = {}
): Request {
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const form = new FormData();
  const ab = fileBytes.buffer.slice(
    fileBytes.byteOffset,
    fileBytes.byteOffset + fileBytes.byteLength
  ) as ArrayBuffer;
  form.append("photo", new File([ab], filename, { type: mimeType }));

  const headers = new Headers(options.extraHeaders);
  if (options.cookieToken) {
    headers.set("cookie", `bas_session=${encodeURIComponent(options.cookieToken)}`);
  }
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? appUrl);
  }

  return new Request(`${appUrl}${reqPath}`, {
    method: "POST",
    headers,
    body: form,
  });
}

describe("Task 15 — Asset Photo Upload Security, Private Serving, EXIF Stripping & Public QR Display (asset_bank_test)", () => {
  let tempUploadDir = "";
  let prevUploadDir: string | undefined;

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;

  let postAssetPhoto: typeof import("@/app/api/assets/[id]/photo/route").POST;
  let getAssetPhoto: typeof import("@/app/api/assets/[id]/photo/route").GET;
  let getPublicScan: typeof import("@/app/api/scan/[qrToken]/route").GET;
  let getPublicScanPhoto: typeof import("@/app/api/scan/[qrToken]/photo/route").GET;

  let adminPusatToken = "";
  let stafToken = "";
  let auditorToken = "";
  let adminCabangAToken = "";

  let kcBnaId = "";
  let assetBnaId = "";
  let assetBnaQr = "";
  let assetNoPhotoQr = "";
  let assetBranchBId = "";
  let assetBranchBQr = "";

  let validJpegWithExif: Buffer;

  beforeAll(async () => {
    tempUploadDir = mkdtempSync(path.join(tmpdir(), "sim-aset-photo-int-"));
    prevUploadDir = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = tempUploadDir;
    resetEnvCache();

    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;

    postAssetPhoto = (await import("@/app/api/assets/[id]/photo/route")).POST;
    getAssetPhoto = (await import("@/app/api/assets/[id]/photo/route")).GET;
    getPublicScan = (await import("@/app/api/scan/[qrToken]/route")).GET;
    getPublicScanPhoto = (await import("@/app/api/scan/[qrToken]/photo/route")).GET;

    await runDemoSeed(prisma, { seedSamplePhotos: true });
    const pwHash = await hashPassword("DemoBank2026!");

    const [admin, staf, auditor, kcBna, catElk, bnaAsset, kpAsset] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } }),
      prisma.assetCategory.findUniqueOrThrow({ where: { code: "ELK" } }),
      prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2025-0001" } }),
      prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2024-0001" } }),
    ]);

    kcBnaId = kcBna.id;
    assetBnaId = bnaAsset.id;
    assetBnaQr = bnaAsset.qrToken;
    assetNoPhotoQr = kpAsset.qrToken;

    const kcLsm = await prisma.unit.create({
      data: { code: "KC-PHT-B", name: "KC Photo Branch B", type: UnitType.KANTOR_CABANG },
    });
    const locB = await prisma.location.create({
      data: { unitId: kcLsm.id, code: "PHT-B-01", name: "Ruang Cabang B" },
    });
    const [acA, acB] = await Promise.all([
      prisma.user.create({
        data: {
          nip: "PHT-ACA-01",
          name: "Admin Cabang A",
          email: "pht.aca@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.ADMIN_CABANG,
          unitId: kcBna.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "PHT-ACB-01",
          name: "Admin Cabang B",
          email: "pht.acb@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.ADMIN_CABANG,
          unitId: kcLsm.id,
        },
      }),
    ]);

    const assetB = await prisma.asset.create({
      data: {
        assetCode: "BAS-ELK-2026-6601",
        qrToken: "pht_branchB_token_12345678901234",
        name: "Server Branch B",
        categoryId: catElk.id,
        brand: "Lenovo",
        acquisitionDate: new Date("2026-01-10"),
        acquisitionCost: "75000000.00",
        usefulLifeYears: 4,
        residualValue: "0.00",
        unitId: kcLsm.id,
        locationId: locB.id,
        holderName: "PIC Branch B",
        createdById: acB.id,
      },
    });
    assetBranchBId = assetB.id;
    assetBranchBQr = assetB.qrToken;

    [adminPusatToken, stafToken, auditorToken, adminCabangAToken] = await Promise.all([
      createSession(prisma, admin.id).then((s) => s.rawToken),
      createSession(prisma, staf.id).then((s) => s.rawToken),
      createSession(prisma, auditor.id).then((s) => s.rawToken),
      createSession(prisma, acA.id).then((s) => s.rawToken),
    ]);

    validJpegWithExif = await sharp({
      create: { width: 1600, height: 1000, channels: 3, background: { r: 0, g: 107, b: 63 } },
    })
      .withExif({
        IFD0: {
          Make: "TestCamGPS",
          ImageDescription: "SENSITIVE_GPS_TAG_12345",
        },
      })
      .jpeg({ quality: 85 })
      .toBuffer();
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    if (prevUploadDir === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = prevUploadDir;
    resetEnvCache();
    if (tempUploadDir) rmSync(tempUploadDir, { recursive: true, force: true });
  });

  test("rejects unauthenticated, CSRF violation, forbidden roles, and cross-branch upload/read with anti-enumeration 404", async () => {
    // 401 unauthenticated
    const unauth = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, validJpegWithExif, "a.jpg", "image/jpeg"),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(unauth.status).toBe(401);

    // 403 CSRF missing Origin
    const noOrigin = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, validJpegWithExif, "a.jpg", "image/jpeg", {
        cookieToken: adminPusatToken,
        origin: null,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(noOrigin.status).toBe(403);

    // 403 forbidden roles
    for (const tok of [stafToken, auditorToken]) {
      const r = await postAssetPhoto(
        buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, validJpegWithExif, "a.jpg", "image/jpeg", {
          cookieToken: tok,
        }),
        { params: Promise.resolve({ id: assetBnaId }) }
      );
      expect(r.status).toBe(403);
    }

    // Cross-branch ADMIN_CABANG A uploading/reading Branch B asset -> IDENTICAL 404 to non-existent asset
    const fakeId = "c_nonexistent_photo_asset_001";
    const crossUpload = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBranchBId}/photo`, validJpegWithExif, "a.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBranchBId }) }
    );
    const missingUpload = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${fakeId}/photo`, validJpegWithExif, "a.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: fakeId }) }
    );
    expect(crossUpload.status).toBe(404);
    expect(missingUpload.status).toBe(404);
    expect(await crossUpload.text()).toBe(await missingUpload.text());

    const crossGet = await getAssetPhoto(
      buildTestRequest(`/api/assets/${assetBranchBId}/photo`, { cookieToken: adminCabangAToken }),
      { params: Promise.resolve({ id: assetBranchBId }) }
    );
    const missingGet = await getAssetPhoto(
      buildTestRequest(`/api/assets/${fakeId}/photo`, { cookieToken: adminCabangAToken }),
      { params: Promise.resolve({ id: fakeId }) }
    );
    expect(crossGet.status).toBe(404);
    expect(missingGet.status).toBe(404);
    expect(await crossGet.text()).toBe(await missingGet.text());
  });

  test("rejects >2MB payload before processing, rejects SVG and disguised .jpg non-image with uniform error", async () => {
    resetRateLimitStore();

    // >2MB request rejected immediately with 413
    const huge = new Uint8Array(2 * 1024 * 1024 + 100_000);
    const hugeRes = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, huge, "huge.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(hugeRes.status).toBe(413);

    // SVG disguised as .jpg, plain text disguised as .jpg, corrupt jpeg -> all return identical 400 body
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const textFile = new TextEncoder().encode("not an image disguised as jpg");
    const corrupt = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02]);

    const resSvg = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, svg, "evil.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    const resText = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, textFile, "fake.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    const resCorrupt = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, corrupt, "corrupt.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );

    expect(resSvg.status).toBe(400);
    expect(resText.status).toBe(400);
    expect(resCorrupt.status).toBe(400);
    const bodySvg = await resSvg.text();
    expect(bodySvg).toBe(await resText.text());
    expect(bodySvg).toBe(await resCorrupt.text());
  });

  test("uploads JPEG with EXIF/GPS, strips metadata to WebP in private UPLOAD_DIR, logs scoped audit, cleans up old file on replace, and serves securely on public QR scan", async () => {
    resetRateLimitStore();

    // 1. Upload photo 1 by ADMIN_CABANG A for KC-BNA asset
    const up1 = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, validJpegWithExif, "../../evil.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(up1.status).toBe(200);
    const assetAfter1 = await prisma.asset.findUniqueOrThrow({ where: { id: assetBnaId } });
    const key1 = assetAfter1.photoStorageKey!;
    expect(key1).toMatch(/^[a-f0-9]{32}\.webp$/);
    expect(assetAfter1.photoMimeType).toBe("image/webp");
    expect(existsSync(path.join(tempUploadDir, key1))).toBe(true);

    // Audit log recorded with branch scope and zero raw image bytes
    const audit1 = await prisma.auditLog.findFirst({
      where: { action: "ASSET_PHOTO_UPDATED", entityId: assetBnaId },
      orderBy: { createdAt: "desc" },
    });
    expect(audit1).not.toBeNull();
    expect(audit1?.scopeBranchId).toBe(kcBnaId);
    expect(JSON.stringify(audit1?.metadata)).not.toContain("SENSITIVE_GPS");

    // 2. Replace with photo 2 -> old file key1 MUST be deleted (no orphan!)
    const png2 = await sharp({
      create: { width: 400, height: 300, channels: 4, background: { r: 161, g: 98, b: 7, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const up2 = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, png2, "replacement.png", "image/png", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(up2.status).toBe(200);
    const assetAfter2 = await prisma.asset.findUniqueOrThrow({ where: { id: assetBnaId } });
    const key2 = assetAfter2.photoStorageKey!;
    expect(key2).toMatch(/^[a-f0-9]{32}\.webp$/);
    expect(key2).not.toBe(key1);
    expect(existsSync(path.join(tempUploadDir, key1))).toBe(false);
    expect(existsSync(path.join(tempUploadDir, key2))).toBe(true);

    // 3. Public QR scan JSON returns ONLY 5 whitelisted fields + hasPhoto + photoUrl (zero sensitive fields)
    const scanRes = await getPublicScan(buildTestRequest(`/api/scan/${assetBnaQr}`), {
      params: Promise.resolve({ qrToken: assetBnaQr }),
    });
    expect(scanRes.status).toBe(200);
    const scanText = await scanRes.text();
    const scanJson = JSON.parse(scanText) as { mode: string; asset: Record<string, unknown> };
    expect(scanJson.mode).toBe("public");
    expect(Object.keys(scanJson.asset).sort()).toEqual([
      "assetCode",
      "categoryName",
      "condition",
      "hasPhoto",
      "name",
      "photoUrl",
      "status",
    ]);
    expect(scanJson.asset.hasPhoto).toBe(true);
    expect(String(scanJson.asset.photoUrl)).toContain(`/api/scan/${assetBnaQr}/photo`);
    expect(scanText).not.toContain("holderName");
    expect(scanText).not.toContain("acquisitionCost");
    expect(scanText).not.toContain(assetBnaId);

    // 4. Public QR photo route serves image/webp with nosniff, private short Cache-Control, and stripped EXIF
    const photoRes = await getPublicScanPhoto(buildTestRequest(`/api/scan/${assetBnaQr}/photo`), {
      params: Promise.resolve({ qrToken: assetBnaQr }),
    });
    expect(photoRes.status).toBe(200);
    expect(photoRes.headers.get("content-type")).toBe("image/webp");
    expect(photoRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(photoRes.headers.get("cache-control")).toContain("private");
    const servedBuf = Buffer.from(await photoRes.arrayBuffer());
    const servedMeta = await sharp(servedBuf).metadata();
    expect(servedMeta.format).toBe("webp");
    expect(servedMeta.exif).toBeUndefined();

    // 5. Anti-enumeration: invalid token vs unknown token vs valid token without photo -> IDENTICAL 404 body
    const pInvalid = await getPublicScanPhoto(buildTestRequest("/api/scan/bad-token/photo"), {
      params: Promise.resolve({ qrToken: "bad-token" }),
    });
    const pMissing = await getPublicScanPhoto(
      buildTestRequest("/api/scan/zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/photo"),
      { params: Promise.resolve({ qrToken: "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz" }) }
    );
    const pNoPhoto = await getPublicScanPhoto(buildTestRequest(`/api/scan/${assetNoPhotoQr}/photo`), {
      params: Promise.resolve({ qrToken: assetNoPhotoQr }),
    });
    expect(pInvalid.status).toBe(404);
    expect(pMissing.status).toBe(404);
    expect(pNoPhoto.status).toBe(404);
    const bodyInvalid = await pInvalid.text();
    expect(bodyInvalid).toBe(await pMissing.text());
    expect(bodyInvalid).toBe(await pNoPhoto.text());

    // 6. Branch B photo uploaded by Admin Pusat -> Branch A logged-in user scanning Branch B QR sees ONLY public_restricted (5 fields + photo, zero sensitive data)
    await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBranchBId}/photo`, validJpegWithExif, "b.jpg", "image/jpeg", {
        cookieToken: adminPusatToken,
      }),
      { params: Promise.resolve({ id: assetBranchBId }) }
    );
    const crossScan = await getPublicScan(
      buildTestRequest(`/api/scan/${assetBranchBQr}`, { cookieToken: adminCabangAToken }),
      { params: Promise.resolve({ qrToken: assetBranchBQr }) }
    );
    expect(crossScan.status).toBe(200);
    const crossScanText = await crossScan.text();
    const crossScanJson = JSON.parse(crossScanText) as { mode: string; asset: Record<string, unknown> };
    expect(crossScanJson.mode).toBe("public_restricted");
    expect(crossScanJson.asset.hasPhoto).toBe(true);
    expect(crossScanText).not.toContain("PIC Branch B");
    expect(crossScanText).not.toContain("75000000");

    // 7. Public photo route enforces same 30 req/min rate limit as public scan
    resetRateLimitStore();
    for (let i = 0; i < 30; i++) {
      const r = await getPublicScanPhoto(buildTestRequest(`/api/scan/${assetBnaQr}/photo`), {
        params: Promise.resolve({ qrToken: assetBnaQr }),
      });
      expect(r.status).toBe(200);
    }
    const r31 = await getPublicScanPhoto(buildTestRequest(`/api/scan/${assetBnaQr}/photo`), {
      params: Promise.resolve({ qrToken: assetBnaQr }),
    });
    expect(r31.status).toBe(429);
    expect(Number(r31.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  test("seed generates synthetic WebP photos without EXIF, and upload endpoint enforces Content-Type and rate limit", async () => {
    resetRateLimitStore();

    // Seeded synthetic asset photo is stored in UPLOAD_DIR, valid WebP, no EXIF, and served via /api/scan/[qrToken]/photo
    const seededWithPhoto = await prisma.asset.findUniqueOrThrow({
      where: { assetCode: "BAS-ELK-2024-0002" },
    });
    expect(seededWithPhoto.photoStorageKey).toMatch(/^[a-f0-9]{32}\.webp$/);
    expect(existsSync(path.join(tempUploadDir, seededWithPhoto.photoStorageKey!))).toBe(true);

    const seededRes = await getPublicScanPhoto(
      buildTestRequest(`/api/scan/${seededWithPhoto.qrToken}/photo`),
      { params: Promise.resolve({ qrToken: seededWithPhoto.qrToken }) }
    );
    expect(seededRes.status).toBe(200);
    expect(seededRes.headers.get("content-type")).toBe("image/webp");
    const seededMeta = await sharp(Buffer.from(await seededRes.arrayBuffer())).metadata();
    expect(seededMeta.format).toBe("webp");
    expect(seededMeta.exif).toBeUndefined();

    // Reject non-multipart upload attempt (415)
    const wrongContentType = await postAssetPhoto(
      buildTestRequest(`/api/assets/${assetBnaId}/photo`, {
        method: "POST",
        cookieToken: adminCabangAToken,
        contentType: "application/x-www-form-urlencoded",
        body: "photo=fake",
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(wrongContentType.status).toBe(415);

    // Rate limit on POST /api/assets/[id]/photo (20 req/min/user -> 21st returns 429)
    resetRateLimitStore();
    const tinyBad = new TextEncoder().encode("not-an-image");
    for (let i = 0; i < 20; i++) {
      const r = await postAssetPhoto(
        buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, tinyBad, "x.jpg", "image/jpeg", {
          cookieToken: adminCabangAToken,
        }),
        { params: Promise.resolve({ id: assetBnaId }) }
      );
      expect(r.status).toBe(400);
    }
    const r21 = await postAssetPhoto(
      buildMultipartPhotoRequest(`/api/assets/${assetBnaId}/photo`, tinyBad, "x.jpg", "image/jpeg", {
        cookieToken: adminCabangAToken,
      }),
      { params: Promise.resolve({ id: assetBnaId }) }
    );
    expect(r21.status).toBe(429);
    expect(Number(r21.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
