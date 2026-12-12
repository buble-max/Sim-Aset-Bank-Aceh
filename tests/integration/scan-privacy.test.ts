import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { UnitType, UserRole } from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { hashPassword } from "@/infrastructure/auth/password";
import { resetRateLimitStore } from "@/infrastructure/security/rate-limit";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 7 — Public 5-Field QR Scan, Anti-Enumeration & Rate Limit (asset_bank_test)", () => {
  let adminToken = "";
  let stafToken = "";
  let kpQrToken = "";
  let kcQrToken = "";

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;
  let getScanByToken: typeof import("@/app/api/scan/[qrToken]/route").GET;
  let postScanLookup: typeof import("@/app/api/scan/lookup/route").POST;

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;
    getScanByToken = (await import("@/app/api/scan/[qrToken]/route")).GET;
    postScanLookup = (await import("@/app/api/scan/lookup/route")).POST;

    await runDemoSeed(prisma);

    const [admin, staf, kpAsset, kcAsset] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
      prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2024-0001" } }),
      prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2025-0001" } }),
    ]);

    kpQrToken = kpAsset.qrToken;
    kcQrToken = kcAsset.qrToken;
    adminToken = (await createSession(prisma, admin.id)).rawToken;
    stafToken = (await createSession(prisma, staf.id)).rawToken;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("unauthenticated GET /api/scan/[qrToken] returns strictly ONLY 5 whitelisted fields", async () => {
    resetRateLimitStore();
    const res = await getScanByToken(buildTestRequest(`/api/scan/${kpQrToken}`), {
      params: Promise.resolve({ qrToken: kpQrToken }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { mode: string; asset: Record<string, unknown> };
    expect(body.mode).toBe("public");
    expect(Object.keys(body.asset).sort()).toEqual([
      "assetCode",
      "categoryName",
      "condition",
      "hasPhoto",
      "name",
      "photoUrl",
      "status",
    ]);

    // Explicitly prove sensitive fields are absent from JSON body
    const text = JSON.stringify(body);
    expect(text).not.toContain("holderName");
    expect(text).not.toContain("Tim Infrastruktur");
    expect(text).not.toContain("KP-TI");
    expect(text).not.toContain("R-SRV-01");
    expect(text).not.toContain("145000000");
    expect(text).not.toContain("acquisitionCost");
    expect(text).not.toContain("netBookValue");
    expect(text).not.toContain(kpQrToken);
  });

  test("invalid token format and valid-format non-existent token return IDENTICAL 404 status and body", async () => {
    resetRateLimitStore();
    const invalidFormatRes = await getScanByToken(
      buildTestRequest("/api/scan/BAS-ELK-2024-0001"),
      { params: Promise.resolve({ qrToken: "BAS-ELK-2024-0001" }) }
    );
    const nonExistentValidFormat = "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz";
    const missingTokenRes = await getScanByToken(
      buildTestRequest(`/api/scan/${nonExistentValidFormat}`),
      { params: Promise.resolve({ qrToken: nonExistentValidFormat }) }
    );

    expect(invalidFormatRes.status).toBe(404);
    expect(missingTokenRes.status).toBe(404);
    expect(await invalidFormatRes.json()).toEqual(await missingTokenRes.json());
  });

  test("authenticated ADMIN_ASET receives full detail; STAF_UNIT gets full detail only for own unit", async () => {
    resetRateLimitStore();
    const adminRes = await getScanByToken(
      buildTestRequest(`/api/scan/${kpQrToken}`, { cookieToken: adminToken }),
      { params: Promise.resolve({ qrToken: kpQrToken }) }
    );
    expect(adminRes.status).toBe(200);
    const adminBody = (await adminRes.json()) as { mode: string; asset: Record<string, unknown> };
    expect(adminBody.mode).toBe("authenticated");
    expect(adminBody.asset.holderName).toBeDefined();
    expect(adminBody.asset.depreciation).toBeDefined();

    // STAF_UNIT (KC-BNA) scanning own KC-BNA asset -> full detail
    const stafOwnRes = await getScanByToken(
      buildTestRequest(`/api/scan/${kcQrToken}`, { cookieToken: stafToken }),
      { params: Promise.resolve({ qrToken: kcQrToken }) }
    );
    expect(stafOwnRes.status).toBe(200);
    const stafOwnBody = (await stafOwnRes.json()) as { mode: string; asset: Record<string, unknown> };
    expect(stafOwnBody.mode).toBe("authenticated");

    // STAF_UNIT (KC-BNA) scanning KP-TI asset -> restricted to 5-field public payload
    const stafOtherRes = await getScanByToken(
      buildTestRequest(`/api/scan/${kpQrToken}`, { cookieToken: stafToken }),
      { params: Promise.resolve({ qrToken: kpQrToken }) }
    );
    expect(stafOtherRes.status).toBe(200);
    const stafOtherBody = (await stafOtherRes.json()) as {
      mode: string;
      asset: Record<string, unknown>;
    };
    expect(stafOtherBody.mode).toBe("public_restricted");
    expect(Object.keys(stafOtherBody.asset).sort()).toEqual([
      "assetCode",
      "categoryName",
      "condition",
      "hasPhoto",
      "name",
      "photoUrl",
      "status",
    ]);
  });

  test("manual asset code lookup (/api/scan/lookup) requires auth, CSRF Origin, valid format, and unit scope", async () => {
    // Unauthenticated -> 401
    const unauth = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        body: { assetCode: "BAS-ELK-2024-0001" },
      })
    );
    expect(unauth.status).toBe(401);

    // Missing Origin (CSRF) -> 403
    const noOrigin = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: stafToken,
        origin: null,
        body: { assetCode: "BAS-ELK-2025-0001" },
      })
    );
    expect(noOrigin.status).toBe(403);

    // Invalid input -> 400
    const badInput = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: stafToken,
        body: { assetCode: "" },
      })
    );
    expect(badInput.status).toBe(400);

    // STAF_UNIT looking up own KC-BNA asset -> 200
    const okOwn = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: stafToken,
        body: { assetCode: "BAS-ELK-2025-0001" },
      })
    );
    expect(okOwn.status).toBe(200);

    // STAF_UNIT looking up KP-TI asset -> anti-enumeration 404 identical to unknown code
    const forbiddenOther = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: stafToken,
        body: { assetCode: "BAS-ELK-2024-0001" },
      })
    );
    const unknownCode = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: stafToken,
        body: { assetCode: "BAS-ELK-2099-9999" },
      })
    );
    expect(forbiddenOther.status).toBe(404);
    expect(unknownCode.status).toBe(404);
    expect(await forbiddenOther.text()).toBe(await unknownCode.text());
  });

  test("public scan endpoint enforces 30 requests/minute per IP rate limit (31st returns 429)", async () => {
    resetRateLimitStore();
    const invalidToken = "not-a-valid-token";

    for (let i = 0; i < 30; i++) {
      const res = await getScanByToken(buildTestRequest(`/api/scan/${invalidToken}`), {
        params: Promise.resolve({ qrToken: invalidToken }),
      });
      expect(res.status).toBe(404);
    }

    const blocked = await getScanByToken(buildTestRequest(`/api/scan/${kpQrToken}`), {
      params: Promise.resolve({ qrToken: kpQrToken }),
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  test("logged-in Branch A user scanning Branch B QR receives strictly 5 public fields (public_restricted), zero financial/history/action data", async () => {
    const pwHash = await hashPassword("DemoBank2026!");
    const [kcBna, catElk] = await Promise.all([
      prisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } }),
      prisma.assetCategory.findUniqueOrThrow({ where: { code: "ELK" } }),
    ]);

    const kcLsm = await prisma.unit.create({
      data: { code: "KC-SCAN-B", name: "KC Scan Cabang B", type: UnitType.KANTOR_CABANG },
    });
    const locB = await prisma.location.create({
      data: { unitId: kcLsm.id, code: "SCB-01", name: "Ruang Brankas Cabang B" },
    });
    const [acA, acB] = await Promise.all([
      prisma.user.create({
        data: {
          nip: "SCAN-ACA-01",
          name: "Admin Cabang A",
          email: "scan.aca@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.ADMIN_CABANG,
          unitId: kcBna.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "SCAN-ACB-01",
          name: "Admin Cabang B",
          email: "scan.acb@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.ADMIN_CABANG,
          unitId: kcLsm.id,
        },
      }),
    ]);

    const branchBAsset = await prisma.asset.create({
      data: {
        assetCode: "BAS-ELK-2026-7777",
        qrToken: "branchB_qr_token_123456789012345",
        name: "Server Khusus Cabang B",
        categoryId: catElk.id,
        brand: "IBM",
        acquisitionDate: new Date("2026-01-10"),
        acquisitionCost: "99500000.00",
        usefulLifeYears: 4,
        residualValue: "5000000.00",
        unitId: kcLsm.id,
        locationId: locB.id,
        holderName: "Pejabat Rahasia Cabang B",
        createdById: acB.id,
      },
    });

    const acAToken = (await createSession(prisma, acA.id)).rawToken;

    const res = await getScanByToken(
      buildTestRequest(`/api/scan/${branchBAsset.qrToken}`, { cookieToken: acAToken }),
      { params: Promise.resolve({ qrToken: branchBAsset.qrToken }) }
    );
    expect(res.status).toBe(200);
    const bodyText = await res.text();
    const json = JSON.parse(bodyText) as { mode: string; asset: Record<string, unknown> };

    expect(json.mode).toBe("public_restricted");
    expect(Object.keys(json.asset).sort()).toEqual([
      "assetCode",
      "categoryName",
      "condition",
      "hasPhoto",
      "name",
      "photoUrl",
      "status",
    ]);
    // Must never leak financial values, holder, location, unit, history, or internal ID
    expect(bodyText).not.toContain("99500000");
    expect(bodyText).not.toContain("Pejabat Rahasia Cabang B");
    expect(bodyText).not.toContain("KC-SCAN-B");
    expect(bodyText).not.toContain("Ruang Brankas Cabang B");
    expect(bodyText).not.toContain("recentMutationsCount");
    expect(bodyText).not.toContain("recentMaintenanceCount");
    expect(bodyText).not.toContain("depreciation");
    expect(bodyText).not.toContain(branchBAsset.id);
  });
});
