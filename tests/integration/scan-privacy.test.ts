import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { runDemoSeed } from "../../prisma/seed";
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
      "name",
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
      "name",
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
});
