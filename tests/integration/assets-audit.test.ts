import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { runDemoSeed } from "../../prisma/seed";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 6 — Asset Management, QR Tokens & Audited Edit (asset_bank_test)", () => {
  let adminToken = "";
  let stafToken = "";
  let kabagToken = "";
  let auditorToken = "";
  let kpTiUnitId = "";
  let locServerId = "";
  let catElkId = "";
  let kpTiAssetId = "";
  let kcAssetId = "";

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;
  let getAssets: typeof import("@/app/api/assets/route").GET;
  let postAsset: typeof import("@/app/api/assets/route").POST;
  let getAssetById: typeof import("@/app/api/assets/[id]/route").GET;
  let patchAssetById: typeof import("@/app/api/assets/[id]/route").PATCH;
  let deleteAssetById: typeof import("@/app/api/assets/[id]/route").DELETE;
  let getAssetQr: typeof import("@/app/api/assets/[id]/qr/route").GET;

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;
    getAssets = (await import("@/app/api/assets/route")).GET;
    postAsset = (await import("@/app/api/assets/route")).POST;
    getAssetById = (await import("@/app/api/assets/[id]/route")).GET;
    patchAssetById = (await import("@/app/api/assets/[id]/route")).PATCH;
    deleteAssetById = (await import("@/app/api/assets/[id]/route")).DELETE;
    getAssetQr = (await import("@/app/api/assets/[id]/qr/route")).GET;

    await runDemoSeed(prisma);

    const [admin, staf, kabag, auditor, kpTi, locSrv, catElk, kpAsset, kcAsset] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "kabag@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KP-TI" } }),
      prisma.location.findFirstOrThrow({ where: { code: "R-SRV-01" } }),
      prisma.assetCategory.findUniqueOrThrow({ where: { code: "ELK" } }),
      prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2024-0001" } }),
      prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2025-0001" } }),
    ]);

    kpTiUnitId = kpTi.id;
    locServerId = locSrv.id;
    catElkId = catElk.id;
    kpTiAssetId = kpAsset.id;
    kcAssetId = kcAsset.id;

    adminToken = (await createSession(prisma, admin.id)).rawToken;
    stafToken = (await createSession(prisma, staf.id)).rawToken;
    kabagToken = (await createSession(prisma, kabag.id)).rawToken;
    auditorToken = (await createSession(prisma, auditor.id)).rawToken;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("rejects unauthenticated and unauthorized roles on asset creation/edit and CSRF violations", async () => {
    expect((await getAssets(buildTestRequest("/api/assets"))).status).toBe(401);

    const samplePayload = {
      name: "Switch Core Cisco",
      categoryId: catElkId,
      brand: "Cisco",
      acquisitionDate: "2026-05-01",
      acquisitionCost: 15000000,
      usefulLifeYears: 4,
      residualValue: 1000000,
      unitId: kpTiUnitId,
      locationId: locServerId,
      holderName: "Tim TI",
    };

    for (const token of [stafToken, kabagToken, auditorToken]) {
      const res = await postAsset(
        buildTestRequest("/api/assets", { method: "POST", cookieToken: token, body: samplePayload })
      );
      expect(res.status).toBe(403);
    }

    // Missing Origin (CSRF)
    const noOrigin = await postAsset(
      buildTestRequest("/api/assets", {
        method: "POST",
        cookieToken: adminToken,
        origin: null,
        body: samplePayload,
      })
    );
    expect(noOrigin.status).toBe(403);

    // Invalid input
    const badInput = await postAsset(
      buildTestRequest("/api/assets", {
        method: "POST",
        cookieToken: adminToken,
        body: { name: "" },
      })
    );
    expect(badInput.status).toBe(400);
  });

  test("creates two assets with distinct 192-bit QR tokens, auto-incremented codes, and ASSET_CREATED audit logs", async () => {
    const base = {
      categoryId: catElkId,
      brand: "Cisco",
      acquisitionDate: "2026-06-10",
      acquisitionCost: 24000000,
      usefulLifeYears: 4,
      residualValue: 2000000,
      unitId: kpTiUnitId,
      locationId: locServerId,
      holderName: "Tim Jaringan (Dummy)",
    };

    const res1 = await postAsset(
      buildTestRequest("/api/assets", {
        method: "POST",
        cookieToken: adminToken,
        body: { ...base, name: "Switch Core A" },
      })
    );
    expect(res1.status).toBe(201);
    const a1 = ((await res1.json()) as { asset: { id: string; assetCode: string; qrToken: string } }).asset;

    const res2 = await postAsset(
      buildTestRequest("/api/assets", {
        method: "POST",
        cookieToken: adminToken,
        body: { ...base, name: "Switch Core B" },
      })
    );
    expect(res2.status).toBe(201);
    const a2 = ((await res2.json()) as { asset: { id: string; assetCode: string; qrToken: string } }).asset;

    expect(a1.assetCode).toBe("BAS-ELK-2026-0002");
    expect(a2.assetCode).toBe("BAS-ELK-2026-0003");
    expect(a1.qrToken).toHaveLength(32);
    expect(a2.qrToken).toHaveLength(32);
    expect(a1.qrToken).not.toBe(a2.qrToken);
    expect(a1.qrToken.includes(a1.assetCode)).toBe(false);

    const audit1 = await prisma.auditLog.findFirst({
      where: { action: "ASSET_CREATED", entityId: a1.id },
    });
    expect(audit1).not.toBeNull();

    // QR label endpoint generates valid PNG data URL
    const qrRes = await getAssetQr(
      buildTestRequest(`/api/assets/${a1.id}/qr`, { cookieToken: adminToken }),
      { params: Promise.resolve({ id: a1.id }) }
    );
    expect(qrRes.status).toBe(200);
    const qrJson = (await qrRes.json()) as { qrDataUrl: string; scanUrl: string };
    expect(qrJson.qrDataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(qrJson.scanUrl.endsWith(`/scan/${a1.qrToken}`)).toBe(true);
  });

  test("records ASSET_UPDATED with before/after metadata in same transaction, locks workflow fields, and blocks DELETE (405)", async () => {
    // Attempt to mutate locked workflow fields directly -> rejected 400
    const lockedAttempt = await patchAssetById(
      buildTestRequest(`/api/assets/${kpTiAssetId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { holderName: "Bypass Holder", status: "DIHAPUSKAN" },
      }),
      { params: Promise.resolve({ id: kpTiAssetId }) }
    );
    expect(lockedAttempt.status).toBe(400);

    // Physical DELETE blocked with 405
    const delRes = await deleteAssetById(
      buildTestRequest(`/api/assets/${kpTiAssetId}`, {
        method: "DELETE",
        cookieToken: adminToken,
      })
    );
    expect(delRes.status).toBe(405);

    // Legitimate edit of financial/valuation fields -> 200 + ASSET_UPDATED audit with before/after
    const editRes = await patchAssetById(
      buildTestRequest(`/api/assets/${kpTiAssetId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: {
          acquisitionCost: 150000000,
          usefulLifeYears: 5,
          residualValue: 12000000,
          notes: "Penyesuaian invoice final pengadaan",
        },
      }),
      { params: Promise.resolve({ id: kpTiAssetId }) }
    );
    expect(editRes.status).toBe(200);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "ASSET_UPDATED", entityId: kpTiAssetId },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    const meta = audit?.metadata as {
      before: Record<string, unknown>;
      after: Record<string, unknown>;
      changedFields: string[];
    };
    expect(meta.changedFields).toContain("acquisitionCost");
    expect(meta.changedFields).toContain("usefulLifeYears");
    expect(meta.before.acquisitionCost).toBe(145000000);
    expect(meta.after.acquisitionCost).toBe(150000000);
    expect(meta.before.usefulLifeYears).toBe(4);
    expect(meta.after.usefulLifeYears).toBe(5);
  });

  test("STAF_UNIT list and detail are strictly scoped to own unit (KC-BNA); KP-TI asset returns anti-enumeration 404 identical to missing ID", async () => {
    const listRes = await getAssets(
      buildTestRequest("/api/assets", { cookieToken: stafToken })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { assets: Array<{ unit: { code: string } }> };
    expect(listJson.assets.length).toBeGreaterThan(0);
    expect(listJson.assets.every((a) => ["KC-BNA", "KCP-LMN"].includes(a.unit.code))).toBe(true);

    const ownDetail = await getAssetById(
      buildTestRequest(`/api/assets/${kcAssetId}`, { cookieToken: stafToken }),
      { params: Promise.resolve({ id: kcAssetId }) }
    );
    expect(ownDetail.status).toBe(200);

    const otherUnitDetail = await getAssetById(
      buildTestRequest(`/api/assets/${kpTiAssetId}`, { cookieToken: stafToken }),
      { params: Promise.resolve({ id: kpTiAssetId }) }
    );
    const missingDetail = await getAssetById(
      buildTestRequest("/api/assets/c_nonexistent_id_00001", { cookieToken: stafToken }),
      { params: Promise.resolve({ id: "c_nonexistent_id_00001" }) }
    );
    expect(otherUnitDetail.status).toBe(404);
    expect(missingDetail.status).toBe(404);
    expect(await otherUnitDetail.text()).toBe(await missingDetail.text());
  });
});
