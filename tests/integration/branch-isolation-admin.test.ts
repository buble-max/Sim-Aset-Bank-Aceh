import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { RequestStatus, RequestType, UnitType, UserAccountStatus, UserRole } from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { hashPassword } from "@/infrastructure/auth/password";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 13 — Branch/KCP Isolation (Anti-IDOR), ADMIN_CABANG Governance, Zero-Gap Handoff & Scoped Audit Logs (asset_bank_test)", () => {
  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;

  let postLogin: typeof import("@/app/api/auth/login/route").POST;
  let getMe: typeof import("@/app/api/auth/me/route").GET;
  let getLookups: typeof import("@/app/api/lookups/route").GET;
  let getAssets: typeof import("@/app/api/assets/route").GET;
  let postAsset: typeof import("@/app/api/assets/route").POST;
  let getAssetById: typeof import("@/app/api/assets/[id]/route").GET;
  let patchAssetById: typeof import("@/app/api/assets/[id]/route").PATCH;
  let getAssetQr: typeof import("@/app/api/assets/[id]/qr/route").GET;
  let postScanLookup: typeof import("@/app/api/scan/lookup/route").POST;
  let getUsers: typeof import("@/app/api/master/users/route").GET;
  let postUser: typeof import("@/app/api/master/users/route").POST;
  let patchUser: typeof import("@/app/api/master/users/[id]/route").PATCH;
  let getRequests: typeof import("@/app/api/requests/route").GET;
  let postRequest: typeof import("@/app/api/requests/route").POST;
  let postReview: typeof import("@/app/api/requests/[id]/review/route").POST;
  let getDamage: typeof import("@/app/api/damage-reports/route").GET;
  let getMaint: typeof import("@/app/api/maintenance/route").GET;
  let getDashboard: typeof import("@/app/api/dashboard/route").GET;
  let getReports: typeof import("@/app/api/reports/route").GET;
  let getExport: typeof import("@/app/api/reports/export/route").GET;
  let getAuditLogs: typeof import("@/app/api/audit-logs/route").GET;

  let adminPusatId = "";
  let adminPusatToken = "";
  let auditorToken = "";

  let kcBnaId = "";
  let kcpLmnId = "";
  let locBnaId = "";
  let locLmnId = "";
  let kcLsmId = "";
  let kcpKruId = "";
  let locLsmId = "";
  let catElkId = "";

  let adminCabangBnaId = "";
  let adminCabangBnaToken = "";
  let kepalaCabangBnaOldId = "";
  let kepalaCabangBnaOldToken = "";
  let adminCabangLsmToken = "";
  let kepalaCabangLsmId = "";
  let stafKcpLmnToken = "";

  let assetBnaId = "";
  let assetLmnId = "";
  let assetLsmId = "";
  let assetLsmCode = "";
  let requestLsmId = "";
  let legacyAuditId = "";
  let hqAuditId = "";
  let lsmAuditId = "";
  let bnaAuditId = "";

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;

    postLogin = (await import("@/app/api/auth/login/route")).POST;
    getMe = (await import("@/app/api/auth/me/route")).GET;
    getLookups = (await import("@/app/api/lookups/route")).GET;
    getAssets = (await import("@/app/api/assets/route")).GET;
    postAsset = (await import("@/app/api/assets/route")).POST;
    getAssetById = (await import("@/app/api/assets/[id]/route")).GET;
    patchAssetById = (await import("@/app/api/assets/[id]/route")).PATCH;
    getAssetQr = (await import("@/app/api/assets/[id]/qr/route")).GET;
    postScanLookup = (await import("@/app/api/scan/lookup/route")).POST;
    getUsers = (await import("@/app/api/master/users/route")).GET;
    postUser = (await import("@/app/api/master/users/route")).POST;
    patchUser = (await import("@/app/api/master/users/[id]/route")).PATCH;
    getRequests = (await import("@/app/api/requests/route")).GET;
    postRequest = (await import("@/app/api/requests/route")).POST;
    postReview = (await import("@/app/api/requests/[id]/review/route")).POST;
    getDamage = (await import("@/app/api/damage-reports/route")).GET;
    getMaint = (await import("@/app/api/maintenance/route")).GET;
    getDashboard = (await import("@/app/api/dashboard/route")).GET;
    getReports = (await import("@/app/api/reports/route")).GET;
    getExport = (await import("@/app/api/reports/export/route")).GET;
    getAuditLogs = (await import("@/app/api/audit-logs/route")).GET;

    await runDemoSeed(prisma);
    const pwHash = await hashPassword("DemoBank2026!");

    const [kp, kcBna, locBna, catElk, adminPusat, auditor] = await Promise.all([
      prisma.unit.findUniqueOrThrow({ where: { code: "KP" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } }),
      prisma.location.findFirstOrThrow({ where: { code: "KC-TLR-01" } }),
      prisma.assetCategory.findUniqueOrThrow({ where: { code: "ELK" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
    ]);

    kcBnaId = kcBna.id;
    locBnaId = locBna.id;
    catElkId = catElk.id;
    adminPusatId = adminPusat.id;
    adminPusatToken = (await createSession(prisma, adminPusat.id)).rawToken;
    auditorToken = (await createSession(prisma, auditor.id)).rawToken;

    // Create Branch B (KC-LSM) + KCP for each branch (KCP-LMN under KC-BNA, KCP-KRU under KC-LSM)
    const kcpLmn = await prisma.unit.create({
      data: {
        code: "KCP-LMN",
        name: "KCP Lamnyong (Dummy)",
        type: UnitType.KCP,
        parentUnitId: kcBna.id,
      },
    });
    const kcLsm = await prisma.unit.create({
      data: {
        code: "KC-LSM",
        name: "Kantor Cabang Lhokseumawe (Dummy)",
        type: UnitType.KANTOR_CABANG,
      },
    });
    const kcpKru = await prisma.unit.create({
      data: {
        code: "KCP-KRU",
        name: "KCP Krueng Geukueh (Dummy)",
        type: UnitType.KCP,
        parentUnitId: kcLsm.id,
      },
    });
    kcpLmnId = kcpLmn.id;
    kcLsmId = kcLsm.id;
    kcpKruId = kcpKru.id;

    const [locLmn, locLsm, locKru] = await Promise.all([
      prisma.location.create({
        data: { unitId: kcpLmn.id, code: "LMN-01", name: "Ruang Layanan KCP Lamnyong" },
      }),
      prisma.location.create({
        data: { unitId: kcLsm.id, code: "LSM-01", name: "Ruang Teller KC Lhokseumawe" },
      }),
      prisma.location.create({
        data: { unitId: kcpKru.id, code: "KRU-01", name: "Ruang Layanan KCP Krueng Geukueh" },
      }),
    ]);
    locLmnId = locLmn.id;
    locLsmId = locLsm.id;

    // Users in KC-BNA & KC-LSM
    const [acBna, kcBnaOld, acLsm, kcLsmHead, stafKcpLmn] = await Promise.all([
      prisma.user.create({
        data: {
          nip: "BNA-AC-001",
          name: "Admin Cabang Banda Aceh",
          email: "ac.bna@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.ADMIN_CABANG,
          unitId: kcBna.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "BNA-KPC-001",
          name: "Kepala Cabang Banda Aceh Lama",
          email: "kpc.bna.old@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.KEPALA_CABANG,
          unitId: kcBna.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "LSM-AC-001",
          name: "Admin Cabang Lhokseumawe",
          email: "ac.lsm@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.ADMIN_CABANG,
          unitId: kcLsm.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "LSM-KPC-001",
          name: "Kepala Cabang Lhokseumawe",
          email: "kpc.lsm@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.KEPALA_CABANG,
          unitId: kcLsm.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "LMN-SKCP-001",
          name: "Staf KCP Lamnyong",
          email: "staf.lmn@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.STAF_KCP,
          unitId: kcpLmn.id,
        },
      }),
    ]);

    adminCabangBnaId = acBna.id;
    kepalaCabangBnaOldId = kcBnaOld.id;
    kepalaCabangLsmId = kcLsmHead.id;
    adminCabangBnaToken = (await createSession(prisma, acBna.id)).rawToken;
    kepalaCabangBnaOldToken = (await createSession(prisma, kcBnaOld.id)).rawToken;
    adminCabangLsmToken = (await createSession(prisma, acLsm.id)).rawToken;
    stafKcpLmnToken = (await createSession(prisma, stafKcpLmn.id)).rawToken;

    // Assets across KC-BNA, KCP-LMN, KC-LSM, KCP-KRU
    const existingBnaAsset = await prisma.asset.findFirstOrThrow({ where: { unitId: kcBna.id } });
    assetBnaId = existingBnaAsset.id;

    const [assetLmn, assetLsm] = await Promise.all([
      prisma.asset.create({
        data: {
          assetCode: "BAS-ELK-2026-0101",
          qrToken: "lmn_token_1234567890123456789012",
          name: "EDC Merchant KCP Lamnyong",
          categoryId: catElk.id,
          brand: "Ingenico",
          acquisitionDate: new Date("2026-01-10"),
          acquisitionCost: "4500000.00",
          usefulLifeYears: 4,
          residualValue: "0.00",
          unitId: kcpLmn.id,
          locationId: locLmn.id,
          holderName: "Teller KCP Lamnyong",
          createdById: acBna.id,
        },
      }),
      prisma.asset.create({
        data: {
          assetCode: "BAS-ELK-2026-0201",
          qrToken: "lsm_token_1234567890123456789012",
          name: "Server Cabang Lhokseumawe",
          categoryId: catElk.id,
          brand: "HPE",
          acquisitionDate: new Date("2026-01-15"),
          acquisitionCost: "85000000.00",
          usefulLifeYears: 4,
          residualValue: "5000000.00",
          unitId: kcLsm.id,
          locationId: locLsm.id,
          holderName: "TI Cabang Lhokseumawe",
          createdById: acLsm.id,
        },
      }),
    ]);
    await prisma.asset.create({
      data: {
        assetCode: "BAS-ELK-2026-0202",
        qrToken: "kru_token_1234567890123456789012",
        name: "Printer KCP Krueng Geukueh",
        categoryId: catElk.id,
        brand: "Epson",
        acquisitionDate: new Date("2026-02-01"),
        acquisitionCost: "6500000.00",
        usefulLifeYears: 4,
        residualValue: "0.00",
        unitId: kcpKru.id,
        locationId: locKru.id,
        holderName: "Teller KCP Krueng Geukueh",
        createdById: acLsm.id,
      },
    });
    assetLmnId = assetLmn.id;
    assetLsmId = assetLsm.id;
    assetLsmCode = assetLsm.assetCode;

    // Request in KC-LSM
    const reqLsm = await prisma.assetRequest.create({
      data: {
        requestNumber: "REQ-HPS-2026-0201",
        type: RequestType.PENGHAPUSAN,
        assetId: assetLsm.id,
        status: RequestStatus.MENUNGGU_PERSETUJUAN,
        requestedById: acLsm.id,
        reason: "Pengajuan penghapusan milik KC-LSM",
      },
    });
    requestLsmId = reqLsm.id;

    // Seed explicit audit logs: 1 legacy NULL scope, 1 HQ scope, 1 KC-LSM scope, 1 KC-BNA (KCP-LMN) scope
    const [legacyLog, hqLog, lsmLog, bnaLog] = await Promise.all([
      prisma.auditLog.create({
        data: {
          actorId: null,
          actorLabel: "LEGACY_SYSTEM",
          action: "LEGACY_UNSCOPED_EVENT",
          entityType: "SYSTEM",
          entityId: "legacy-1",
          summary: "Log historis sebelum v2 tanpa scope",
          scopeUnitId: null,
          scopeBranchId: null,
        },
      }),
      prisma.auditLog.create({
        data: {
          actorId: adminPusat.id,
          actorLabel: "Admin Pusat",
          action: "HQ_ONLY_EVENT",
          entityType: "UNIT",
          entityId: kp.id,
          summary: "Aktivitas khusus Kantor Pusat",
          scopeUnitId: kp.id,
          scopeBranchId: kp.id,
        },
      }),
      prisma.auditLog.create({
        data: {
          actorId: acLsm.id,
          actorLabel: "Admin Cabang LSM",
          action: "LSM_BRANCH_EVENT",
          entityType: "ASSET",
          entityId: assetLsm.id,
          summary: "Aktivitas khusus KC Lhokseumawe",
          scopeUnitId: kcLsm.id,
          scopeBranchId: kcLsm.id,
        },
      }),
      prisma.auditLog.create({
        data: {
          actorId: acBna.id,
          actorLabel: "Admin Cabang BNA",
          action: "BNA_KCP_EVENT",
          entityType: "ASSET",
          entityId: assetLmn.id,
          summary: "Aktivitas KCP Lamnyong di bawah KC Banda Aceh",
          scopeUnitId: kcpLmn.id,
          scopeBranchId: kcBna.id,
        },
      }),
    ]);
    legacyAuditId = legacyLog.id;
    hqAuditId = hqLog.id;
    lsmAuditId = lsmLog.id;
    bnaAuditId = bnaLog.id;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("isolates listings, lookups, dashboard, reports, and PDF/Excel exports strictly between KC-BNA and KC-LSM", async () => {
    // Lookups for ADMIN_CABANG KC-BNA contain ONLY KC-BNA & KCP-LMN
    const lookupRes = await getLookups(
      buildTestRequest("/api/lookups", { cookieToken: adminCabangBnaToken })
    );
    expect(lookupRes.status).toBe(200);
    const lookupJson = (await lookupRes.json()) as { units: Array<{ code: string }> };
    const unitCodes = lookupJson.units.map((u) => u.code).sort();
    expect(unitCodes).toEqual(["KC-BNA", "KCP-LMN"]);

    // Assets list for ADMIN_CABANG KC-BNA includes KC-BNA & KCP-LMN, excludes KC-LSM, KCP-KRU, KP-*
    const assetsRes = await getAssets(
      buildTestRequest("/api/assets", { cookieToken: adminCabangBnaToken })
    );
    expect(assetsRes.status).toBe(200);
    const assetsJson = (await assetsRes.json()) as { assets: Array<{ id: string; unit: { code: string } }> };
    expect(assetsJson.assets.some((a) => a.id === assetBnaId)).toBe(true);
    expect(assetsJson.assets.some((a) => a.id === assetLmnId)).toBe(true);
    expect(assetsJson.assets.every((a) => ["KC-BNA", "KCP-LMN"].includes(a.unit.code))).toBe(true);

    // STAF_KCP Lamnyong sees ONLY KCP-LMN assets (not even KC-BNA parent assets)
    const kcpAssetsRes = await getAssets(
      buildTestRequest("/api/assets", { cookieToken: stafKcpLmnToken })
    );
    expect(kcpAssetsRes.status).toBe(200);
    const kcpAssetsJson = (await kcpAssetsRes.json()) as { assets: Array<{ unit: { code: string } }> };
    expect(kcpAssetsJson.assets.length).toBeGreaterThan(0);
    expect(kcpAssetsJson.assets.every((a) => a.unit.code === "KCP-LMN")).toBe(true);

    // Users, Requests, Damage Reports, Maintenance, Dashboard for KC-BNA exclude KC-LSM
    const [usersRes, reqsRes, dmgRes, maintRes, dashRes] = await Promise.all([
      getUsers(buildTestRequest("/api/master/users", { cookieToken: adminCabangBnaToken })),
      getRequests(buildTestRequest("/api/requests", { cookieToken: adminCabangBnaToken })),
      getDamage(buildTestRequest("/api/damage-reports", { cookieToken: adminCabangBnaToken })),
      getMaint(buildTestRequest("/api/maintenance", { cookieToken: adminCabangBnaToken })),
      getDashboard(buildTestRequest("/api/dashboard", { cookieToken: adminCabangBnaToken })),
    ]);
    expect(usersRes.status).toBe(200);
    const usersJson = (await usersRes.json()) as { users: Array<{ unit: { code: string } }> };
    expect(usersJson.users.every((u) => ["KC-BNA", "KCP-LMN"].includes(u.unit.code))).toBe(true);

    expect(reqsRes.status).toBe(200);
    const reqsJson = (await reqsRes.json()) as { requests: Array<{ id: string }> };
    expect(reqsJson.requests.some((r) => r.id === requestLsmId)).toBe(false);
    expect(dmgRes.status).toBe(200);
    expect(maintRes.status).toBe(200);
    expect(dashRes.status).toBe(200);

    // Report & Export cross-branch filter -> 403; default report contains only KC-BNA + KCP-LMN
    const crossReport = await getReports(
      buildTestRequest(`/api/reports?type=assets_by_unit&unitId=${kcLsmId}`, {
        cookieToken: adminCabangBnaToken,
      })
    );
    expect(crossReport.status).toBe(403);

    const crossExportPdf = await getExport(
      buildTestRequest(`/api/reports/export?type=assets_by_unit&format=pdf&unitId=${kcLsmId}`, {
        cookieToken: adminCabangBnaToken,
      })
    );
    expect(crossExportPdf.status).toBe(403);

    const crossExportXlsx = await getExport(
      buildTestRequest(`/api/reports/export?type=assets_by_unit&format=xlsx&unitId=${kcpKruId}`, {
        cookieToken: adminCabangBnaToken,
      })
    );
    expect(crossExportXlsx.status).toBe(403);

    const ownReport = await getReports(
      buildTestRequest("/api/reports?type=assets_by_unit", { cookieToken: adminCabangBnaToken })
    );
    expect(ownReport.status).toBe(200);
    const ownReportJson = (await ownReport.json()) as { rows: Array<{ unitCode: string }> };
    expect(ownReportJson.rows.every((r) => ["KC-BNA", "KCP-LMN"].includes(r.unitCode))).toBe(true);
  });

  test("returns IDENTICAL anti-enumeration 404 response for non-existent ID and out-of-scope branch ID", async () => {
    const fakeId = "c_nonexistent_id_000000000001";

    // Asset GET
    const assetOut = await getAssetById(
      buildTestRequest(`/api/assets/${assetLsmId}`, { cookieToken: adminCabangBnaToken }),
      { params: Promise.resolve({ id: assetLsmId }) }
    );
    const assetMissing = await getAssetById(
      buildTestRequest(`/api/assets/${fakeId}`, { cookieToken: adminCabangBnaToken }),
      { params: Promise.resolve({ id: fakeId }) }
    );
    expect(assetOut.status).toBe(404);
    expect(assetMissing.status).toBe(404);
    expect(await assetOut.text()).toBe(await assetMissing.text());

    // Asset PATCH
    const patchOut = await patchAssetById(
      buildTestRequest(`/api/assets/${assetLsmId}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { name: "Tamper Cabang Lain" },
      }),
      { params: Promise.resolve({ id: assetLsmId }) }
    );
    const patchMissing = await patchAssetById(
      buildTestRequest(`/api/assets/${fakeId}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { name: "Tamper Tidak Ada" },
      }),
      { params: Promise.resolve({ id: fakeId }) }
    );
    expect(patchOut.status).toBe(404);
    expect(patchMissing.status).toBe(404);
    expect(await patchOut.text()).toBe(await patchMissing.text());

    // Asset QR
    const qrOut = await getAssetQr(
      buildTestRequest(`/api/assets/${assetLsmId}/qr`, { cookieToken: adminCabangBnaToken }),
      { params: Promise.resolve({ id: assetLsmId }) }
    );
    const qrMissing = await getAssetQr(
      buildTestRequest(`/api/assets/${fakeId}/qr`, { cookieToken: adminCabangBnaToken }),
      { params: Promise.resolve({ id: fakeId }) }
    );
    expect(qrOut.status).toBe(404);
    expect(qrMissing.status).toBe(404);
    expect(await qrOut.text()).toBe(await qrMissing.text());

    // User PATCH (KC-BNA admin trying to touch KC-LSM user ID)
    const userOut = await patchUser(
      buildTestRequest(`/api/master/users/${kepalaCabangLsmId}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { isActive: false },
      }),
      { params: Promise.resolve({ id: kepalaCabangLsmId }) }
    );
    const userMissing = await patchUser(
      buildTestRequest(`/api/master/users/${fakeId}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { isActive: false },
      }),
      { params: Promise.resolve({ id: fakeId }) }
    );
    expect(userOut.status).toBe(404);
    expect(userMissing.status).toBe(404);
    expect(await userOut.text()).toBe(await userMissing.text());

    // Scan manual lookup cross-branch
    const lookupOut = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: { assetCode: assetLsmCode },
      })
    );
    const lookupMissing = await postScanLookup(
      buildTestRequest("/api/scan/lookup", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: { assetCode: "BAS-ELK-2099-9999" },
      })
    );
    expect(lookupOut.status).toBe(404);
    expect(lookupMissing.status).toBe(404);
    expect(await lookupOut.text()).toBe(await lookupMissing.text());
  });

  test("isolates audit_logs strictly: legacy NULL & HQ logs visible ONLY to HQ roles, never to ADMIN_CABANG or KEPALA_CABANG", async () => {
    // HQ Auditor sees legacy NULL + HQ + LSM + BNA
    const audRes = await getAuditLogs(
      buildTestRequest("/api/audit-logs?pageSize=100", { cookieToken: auditorToken })
    );
    expect(audRes.status).toBe(200);
    const audIds = new Set(
      ((await audRes.json()) as { logs: Array<{ id: string }> }).logs.map((l) => l.id)
    );
    expect(audIds.has(legacyAuditId)).toBe(true);
    expect(audIds.has(hqAuditId)).toBe(true);
    expect(audIds.has(lsmAuditId)).toBe(true);
    expect(audIds.has(bnaAuditId)).toBe(true);

    // ADMIN_CABANG KC-BNA sees BNA/KCP-LMN log ONLY; NEVER legacy NULL, HQ, or KC-LSM
    const bnaRes = await getAuditLogs(
      buildTestRequest("/api/audit-logs?pageSize=100", { cookieToken: adminCabangBnaToken })
    );
    expect(bnaRes.status).toBe(200);
    const bnaIds = new Set(
      ((await bnaRes.json()) as { logs: Array<{ id: string }> }).logs.map((l) => l.id)
    );
    expect(bnaIds.has(bnaAuditId)).toBe(true);
    expect(bnaIds.has(legacyAuditId)).toBe(false);
    expect(bnaIds.has(hqAuditId)).toBe(false);
    expect(bnaIds.has(lsmAuditId)).toBe(false);

    // ADMIN_CABANG KC-LSM sees KC-LSM log ONLY
    const lsmRes = await getAuditLogs(
      buildTestRequest("/api/audit-logs?pageSize=100", { cookieToken: adminCabangLsmToken })
    );
    expect(lsmRes.status).toBe(200);
    const lsmIds = new Set(
      ((await lsmRes.json()) as { logs: Array<{ id: string }> }).logs.map((l) => l.id)
    );
    expect(lsmIds.has(lsmAuditId)).toBe(true);
    expect(lsmIds.has(legacyAuditId)).toBe(false);
    expect(lsmIds.has(hqAuditId)).toBe(false);
    expect(lsmIds.has(bnaAuditId)).toBe(false);

    // STAF_KCP denied audit logs
    const kcpAuditRes = await getAuditLogs(
      buildTestRequest("/api/audit-logs", { cookieToken: stafKcpLmnToken })
    );
    expect(kcpAuditRes.status).toBe(403);
  });

  test("enforces ADMIN_CABANG bounds, MENUNGGU_AKTIVASI login block, zero-gap atomic handoff, and uninterrupted pending request approval", async () => {
    // 1. ADMIN_CABANG can create asset in own branch/KCP, blocked on other branch
    const createOwnAsset = await postAsset(
      buildTestRequest("/api/assets", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          name: "Scanner Cek KCP Lamnyong",
          categoryId: catElkId,
          brand: "Canon",
          acquisitionDate: "2026-06-01",
          acquisitionCost: 12000000,
          usefulLifeYears: 4,
          residualValue: 500000,
          unitId: kcpLmnId,
          locationId: locLmnId,
          holderName: "Staf KCP Lamnyong",
        },
      })
    );
    expect(createOwnAsset.status).toBe(201);

    const createCrossAsset = await postAsset(
      buildTestRequest("/api/assets", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          name: "Aset Ilegal Cabang Lain",
          categoryId: catElkId,
          brand: "Dell",
          acquisitionDate: "2026-06-01",
          acquisitionCost: 12000000,
          usefulLifeYears: 4,
          residualValue: 0,
          unitId: kcLsmId,
          locationId: locLsmId,
          holderName: "Intruder",
        },
      })
    );
    expect(createCrossAsset.status).toBe(403);

    // 2. ADMIN_CABANG blocked from creating forbidden roles or changing own role
    for (const badRole of [
      UserRole.ADMIN_CABANG,
      UserRole.ADMIN_ASET,
      UserRole.AUDITOR,
      UserRole.KEPALA_BAGIAN,
      UserRole.KASIE_UMUM,
      UserRole.KASIE_OPERASIONAL,
      UserRole.STAF_UNIT,
    ]) {
      const r = await postUser(
        buildTestRequest("/api/master/users", {
          method: "POST",
          cookieToken: adminCabangBnaToken,
          body: {
            nip: `BAD-${badRole}`,
            name: `Forbidden ${badRole}`,
            email: `bad.${badRole.toLowerCase()}@demo.bankaceh.local`,
            password: "ValidPass2026!",
            role: badRole,
            unitId: kcBnaId,
          },
        })
      );
      expect(r.status).toBe(403);
    }

    const selfEdit = await patchUser(
      buildTestRequest(`/api/master/users/${adminCabangBnaId}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { role: UserRole.KEPALA_CABANG },
      }),
      { params: Promise.resolve({ id: adminCabangBnaId }) }
    );
    expect(selfEdit.status).toBe(403);

    // 3. Submit a pending MUTASI request in KC-BNA BEFORE replacing KEPALA_CABANG
    const submitMutasi = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          type: RequestType.MUTASI,
          assetId: assetBnaId,
          reason: "Mutasi aset operasional ke KCP Lamnyong untuk layanan",
          toUnitId: kcpLmnId,
          toLocationId: locLmnId,
          toHolder: "Teller KCP Lamnyong",
        },
      })
    );
    expect(submitMutasi.status).toBe(201);
    const pendingReqId = ((await submitMutasi.json()) as { request: { id: string } }).request.id;

    // ADMIN_CABANG must NEVER be able to approve any request
    const acApproveAttempt = await postReview(
      buildTestRequest(`/api/requests/${pendingReqId}/review`, {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: { decision: "APPROVE", notes: "Self approve attempt" },
      }),
      { params: Promise.resolve({ id: pendingReqId }) }
    );
    expect(acApproveAttempt.status).toBe(403);

    // 4. ADMIN_CABANG creates replacement KEPALA_CABANG while incumbent is still AKTIF -> MENUNGGU_AKTIVASI
    const createNewKcRes = await postUser(
      buildTestRequest("/api/master/users", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          nip: "BNA-KPC-002",
          name: "Kepala Cabang Banda Aceh Baru",
          email: "kpc.bna.new@demo.bankaceh.local",
          password: "ValidPass2026!",
          role: UserRole.KEPALA_CABANG,
          unitId: kcBnaId,
        },
      })
    );
    expect(createNewKcRes.status).toBe(201);
    const createdNewKc = ((await createNewKcRes.json()) as {
      user: { id: string; isActive: boolean; accountStatus: string };
    }).user;
    expect(createdNewKc.isActive).toBe(false);
    expect(createdNewKc.accountStatus).toBe(UserAccountStatus.MENUNGGU_AKTIVASI);

    // Pending account MUST NOT be able to login
    const pendingLoginRes = await postLogin(
      buildTestRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: "kpc.bna.new@demo.bankaceh.local", password: "ValidPass2026!" },
      })
    );
    expect(pendingLoginRes.status).toBe(401);

    // ADMIN_CABANG cannot activate its own created KEPALA_CABANG
    const acActivateAttempt = await patchUser(
      buildTestRequest(`/api/master/users/${createdNewKc.id}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { isActive: true },
      }),
      { params: Promise.resolve({ id: createdNewKc.id }) }
    );
    expect(acActivateAttempt.status).toBe(403);

    // 5. Admin Pusat activates replacement KEPALA_CABANG -> atomic handoff:
    //    incumbent deactivated + incumbent session revoked + USER_ACTIVATED logged (scopeBranchId=KC-BNA)
    const activateRes = await patchUser(
      buildTestRequest(`/api/master/users/${createdNewKc.id}`, {
        method: "PATCH",
        cookieToken: adminPusatToken,
        body: { isActive: true, notes: "SK Pengangkatan Kepala Cabang Baru" },
      }),
      { params: Promise.resolve({ id: createdNewKc.id }) }
    );
    expect(activateRes.status).toBe(200);

    // Incumbent's existing session is immediately invalidated (401)
    const oldMeRes = await getMe(
      buildTestRequest("/api/auth/me", { cookieToken: kepalaCabangBnaOldToken })
    );
    expect(oldMeRes.status).toBe(401);

    // Check DB state & USER_ACTIVATED audit log scoped to KC-BNA
    const [oldDb, newDb, activatedAudit] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: kepalaCabangBnaOldId } }),
      prisma.user.findUniqueOrThrow({ where: { id: createdNewKc.id } }),
      prisma.auditLog.findFirst({
        where: { action: "USER_ACTIVATED", entityId: createdNewKc.id },
      }),
    ]);
    expect(oldDb.isActive).toBe(false);
    expect(oldDb.accountStatus).toBe(UserAccountStatus.NONAKTIF);
    expect(newDb.isActive).toBe(true);
    expect(newDb.accountStatus).toBe(UserAccountStatus.AKTIF);
    expect(newDb.activatedById).toBe(adminPusatId);
    expect(activatedAudit).not.toBeNull();
    expect(activatedAudit?.scopeBranchId).toBe(kcBnaId);

    // Replacement KEPALA_CABANG can now login and approve the in-flight MUTASI request (no stalled queue!)
    const newKcSession = await createSession(prisma, createdNewKc.id);
    const approveInFlight = await postReview(
      buildTestRequest(`/api/requests/${pendingReqId}/review`, {
        method: "POST",
        cookieToken: newKcSession.rawToken,
        body: { decision: "APPROVE", notes: "Disetujui oleh Kepala Cabang pengganti" },
      }),
      { params: Promise.resolve({ id: pendingReqId }) }
    );
    expect(approveInFlight.status).toBe(200);

    // 6. Second active STAF_KCP in KCP-LMN rejected with 409 (quota max 1 active per KCP)
    const dupStafKcp = await postUser(
      buildTestRequest("/api/master/users", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          nip: "LMN-SKCP-002",
          name: "Staf KCP Duplikat",
          email: "staf2.lmn@demo.bankaceh.local",
          password: "ValidPass2026!",
          role: UserRole.STAF_KCP,
          unitId: kcpLmnId,
        },
      })
    );
    expect(dupStafKcp.status).toBe(409);
  });
});
