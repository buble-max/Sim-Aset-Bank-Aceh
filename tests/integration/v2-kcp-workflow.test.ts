import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  ApprovalFlow,
  DamageSeverity,
  MaintenanceType,
  RequestStatus,
  RequestType,
  UnitType,
  UserRole,
} from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { hashPassword } from "@/infrastructure/auth/password";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 14 — 2-Stage KCP Approval, Kasie Umum/Operasional Branch & HQ Workflow, Role+Unit Handoff & CAS Concurrency (asset_bank_test)", () => {
  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;

  let getRequests: typeof import("@/app/api/requests/route").GET;
  let postRequest: typeof import("@/app/api/requests/route").POST;
  let postReview: typeof import("@/app/api/requests/[id]/review/route").POST;
  let postExecute: typeof import("@/app/api/requests/[id]/execute/route").POST;
  let postDamage: typeof import("@/app/api/damage-reports/route").POST;
  let postDamageVerify: typeof import("@/app/api/damage-reports/[id]/verify/route").POST;
  let postMaint: typeof import("@/app/api/maintenance/route").POST;
  let patchMaint: typeof import("@/app/api/maintenance/[id]/route").PATCH;
  let postUser: typeof import("@/app/api/master/users/route").POST;
  let patchUser: typeof import("@/app/api/master/users/[id]/route").PATCH;

  // Units & locations
  let kcBnaId = "";
  let kcpLmnId = "";
  let locLmnId = "";
  let kpTiId = "";
  let locServerId = "";

  // Assets
  let assetKcpId = "";
  let assetKcp2Id = "";
  let assetKcId = "";
  let assetHpId = "";

  // Tokens
  let adminPusatToken = "";
  let kabagToken = "";
  let kasieUmumHqToken = "";
  let kasieOpsHqToken = "";

  let adminCabangBnaToken = "";
  let kepalaCabangBnaToken = "";
  let kasieUmumBnaToken = "";
  let kasieOpsBnaToken = "";
  let kepalaKcpLmnOldToken = "";
  let stafKcpLmnToken = "";
  let kasieUmumLsmToken = "";

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;

    getRequests = (await import("@/app/api/requests/route")).GET;
    postRequest = (await import("@/app/api/requests/route")).POST;
    postReview = (await import("@/app/api/requests/[id]/review/route")).POST;
    postExecute = (await import("@/app/api/requests/[id]/execute/route")).POST;
    postDamage = (await import("@/app/api/damage-reports/route")).POST;
    postDamageVerify = (await import("@/app/api/damage-reports/[id]/verify/route")).POST;
    postMaint = (await import("@/app/api/maintenance/route")).POST;
    patchMaint = (await import("@/app/api/maintenance/[id]/route")).PATCH;
    postUser = (await import("@/app/api/master/users/route")).POST;
    patchUser = (await import("@/app/api/master/users/[id]/route")).PATCH;

    await runDemoSeed(prisma);
    const pwHash = await hashPassword("DemoBank2026!");

    const [kpUmum, kpTi, kcBna, catElk, locSrv, adminPusat, kabag, kpAsset, kcAsset] =
      await Promise.all([
        prisma.unit.findUniqueOrThrow({ where: { code: "KP-UMUM" } }),
        prisma.unit.findUniqueOrThrow({ where: { code: "KP-TI" } }),
        prisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } }),
        prisma.assetCategory.findUniqueOrThrow({ where: { code: "ELK" } }),
        prisma.location.findFirstOrThrow({ where: { code: "R-SRV-01" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "kabag@demo.bankaceh.local" } }),
        prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2024-0001" } }),
        prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2025-0001" } }),
      ]);

    kcBnaId = kcBna.id;
    kpTiId = kpTi.id;
    locServerId = locSrv.id;
    assetHpId = kpAsset.id;
    assetKcId = kcAsset.id;

    // Create KCP Lamnyong under KC-BNA and Branch B (KC-LSM)
    const [kcpLmn, kcLsm] = await Promise.all([
      prisma.unit.create({
        data: { code: "KCP-LMN", name: "KCP Lamnyong", type: UnitType.KCP, parentUnitId: kcBna.id },
      }),
      prisma.unit.create({
        data: { code: "KC-LSM", name: "KC Lhokseumawe", type: UnitType.KANTOR_CABANG },
      }),
    ]);
    kcpLmnId = kcpLmn.id;
    const locLmn = await prisma.location.create({
      data: { unitId: kcpLmn.id, code: "LMN-01", name: "Ruang Layanan KCP Lamnyong" },
    });
    locLmnId = locLmn.id;

    const [
      kuHq,
      koHq,
      acBna,
      kpcBna,
      kuBna,
      koBna,
      kkcpOld,
      skcpLmn,
      kuLsm,
    ] = await Promise.all([
      prisma.user.create({
        data: { nip: "T14-KU-HQ", name: "Kasie Umum Pusat", email: "ku.hq@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KASIE_UMUM, unitId: kpUmum.id },
      }),
      prisma.user.create({
        data: { nip: "T14-KO-HQ", name: "Kasie Ops Pusat", email: "ko.hq@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KASIE_OPERASIONAL, unitId: kpUmum.id },
      }),
      prisma.user.create({
        data: { nip: "T14-AC-BNA", name: "Admin Cabang BNA", email: "ac.bna@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.ADMIN_CABANG, unitId: kcBna.id },
      }),
      prisma.user.create({
        data: { nip: "T14-KPC-BNA", name: "Kepala Cabang BNA", email: "kpc.bna@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KEPALA_CABANG, unitId: kcBna.id },
      }),
      prisma.user.create({
        data: { nip: "T14-KU-BNA", name: "Kasie Umum BNA", email: "ku.bna@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KASIE_UMUM, unitId: kcBna.id },
      }),
      prisma.user.create({
        data: { nip: "T14-KO-BNA", name: "Kasie Ops BNA", email: "ko.bna@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KASIE_OPERASIONAL, unitId: kcBna.id },
      }),
      prisma.user.create({
        data: { nip: "T14-KKCP-OLD", name: "Kepala KCP Lamnyong Lama", email: "kkcp.old@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KEPALA_KCP, unitId: kcpLmn.id },
      }),
      prisma.user.create({
        data: { nip: "T14-SKCP-LMN", name: "Rina Staf KCP Lamnyong", email: "skcp.lmn@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.STAF_KCP, unitId: kcpLmn.id },
      }),
      prisma.user.create({
        data: { nip: "T14-KU-LSM", name: "Kasie Umum LSM", email: "ku.lsm@demo.bankaceh.local", passwordHash: pwHash, role: UserRole.KASIE_UMUM, unitId: kcLsm.id },
      }),
    ]);

    const [aKcp1, aKcp2] = await Promise.all([
      prisma.asset.create({
        data: {
          assetCode: "BAS-ELK-2026-0401",
          qrToken: "t14_kcp1_token_12345678901234567",
          name: "AC Standing KCP Lamnyong",
          categoryId: catElk.id,
          brand: "Daikin",
          acquisitionDate: new Date("2026-01-10"),
          acquisitionCost: "18000000.00",
          usefulLifeYears: 4,
          residualValue: "0.00",
          unitId: kcpLmn.id,
          locationId: locLmn.id,
          holderName: "Layanan KCP Lamnyong",
          createdById: acBna.id,
        },
      }),
      prisma.asset.create({
        data: {
          assetCode: "BAS-ELK-2026-0402",
          qrToken: "t14_kcp2_token_12345678901234567",
          name: "Printer Antrean KCP Lamnyong",
          categoryId: catElk.id,
          brand: "Epson",
          acquisitionDate: new Date("2026-01-12"),
          acquisitionCost: "7500000.00",
          usefulLifeYears: 4,
          residualValue: "0.00",
          unitId: kcpLmn.id,
          locationId: locLmn.id,
          holderName: "CS KCP Lamnyong",
          createdById: acBna.id,
        },
      }),
    ]);
    assetKcpId = aKcp1.id;
    assetKcp2Id = aKcp2.id;

    [
      adminPusatToken,
      kabagToken,
      kasieUmumHqToken,
      kasieOpsHqToken,
      adminCabangBnaToken,
      kepalaCabangBnaToken,
      kasieUmumBnaToken,
      kasieOpsBnaToken,
      kepalaKcpLmnOldToken,
      stafKcpLmnToken,
      kasieUmumLsmToken,
    ] = await Promise.all([
      createSession(prisma, adminPusat.id).then((s) => s.rawToken),
      createSession(prisma, kabag.id).then((s) => s.rawToken),
      createSession(prisma, kuHq.id).then((s) => s.rawToken),
      createSession(prisma, koHq.id).then((s) => s.rawToken),
      createSession(prisma, acBna.id).then((s) => s.rawToken),
      createSession(prisma, kpcBna.id).then((s) => s.rawToken),
      createSession(prisma, kuBna.id).then((s) => s.rawToken),
      createSession(prisma, koBna.id).then((s) => s.rawToken),
      createSession(prisma, kkcpOld.id).then((s) => s.rawToken),
      createSession(prisma, skcpLmn.id).then((s) => s.rawToken),
      createSession(prisma, kuLsm.id).then((s) => s.rawToken),
    ]);
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("2-stage KCP maintenance flow with KEPALA_KCP handoff mid-flight, KASIE_UMUM queue details, and ADMIN_CABANG execution", async () => {
    // 1. STAF_KCP submits PEMELIHARAAN -> MENUNGGU_PERSETUJUAN_TAHAP_1 (TWO_STAGE_KCP)
    const submitRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: stafKcpLmnToken,
        body: {
          type: RequestType.PEMELIHARAAN,
          assetId: assetKcpId,
          reason: "Cuci AC dan isi freon rutin ruang layanan KCP",
        },
      })
    );
    expect(submitRes.status).toBe(201);
    const created = ((await submitRes.json()) as {
      request: { id: string; status: string; approvalFlow: string };
    }).request;
    expect(created.status).toBe(RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_1);
    expect(created.approvalFlow).toBe(ApprovalFlow.TWO_STAGE_KCP);

    // KASIE_UMUM, KEPALA_CABANG, ADMIN_CABANG, STAF_KCP cannot approve Stage 1
    for (const tok of [kasieUmumBnaToken, kepalaCabangBnaToken, adminCabangBnaToken, stafKcpLmnToken]) {
      const bad = await postReview(
        buildTestRequest(`/api/requests/${created.id}/review`, {
          method: "POST",
          cookieToken: tok,
          body: { decision: "APPROVE", notes: "Bypass tahap 1" },
        }),
        { params: Promise.resolve({ id: created.id }) }
      );
      expect(bad.status).toBe(403);
    }

    // 2. Replace KEPALA_KCP while request is in flight -> replacement KEPALA_KCP approves Stage 1!
    const createReplacement = await postUser(
      buildTestRequest("/api/master/users", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          nip: "T14-KKCP-NEW",
          name: "Bustami Kepala KCP Baru",
          email: "kkcp.new@demo.bankaceh.local",
          password: "ValidPass2026!",
          role: UserRole.KEPALA_KCP,
          unitId: kcpLmnId,
        },
      })
    );
    expect(createReplacement.status).toBe(201);
    const newKkcpId = ((await createReplacement.json()) as { user: { id: string } }).user.id;

    const activateRes = await patchUser(
      buildTestRequest(`/api/master/users/${newKkcpId}`, {
        method: "PATCH",
        cookieToken: adminPusatToken,
        body: { isActive: true, notes: "Penggantian Kepala KCP Lamnyong" },
      }),
      { params: Promise.resolve({ id: newKkcpId }) }
    );
    expect(activateRes.status).toBe(200);
    const newKkcpToken = (await createSession(prisma, newKkcpId)).rawToken;

    // Old KEPALA_KCP session is revoked -> 401
    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${created.id}/review`, {
            method: "POST",
            cookieToken: kepalaKcpLmnOldToken,
            body: { decision: "APPROVE", notes: "Sesi lama" },
          }),
          { params: Promise.resolve({ id: created.id }) }
        )
      ).status
    ).toBe(401);

    // New KEPALA_KCP approves Stage 1 -> MENUNGGU_PERSETUJUAN_TAHAP_2
    const stage1Res = await postReview(
      buildTestRequest(`/api/requests/${created.id}/review`, {
        method: "POST",
        cookieToken: newKkcpToken,
        body: { decision: "APPROVE", notes: "Disetujui Kepala KCP pengganti, mohon tindak lanjut cabang" },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(stage1Res.status).toBe(200);
    const stage1Json = (await stage1Res.json()) as { request: { status: string; stage1ReviewedById: string } };
    expect(stage1Json.request.status).toBe(RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_2);
    expect(stage1Json.request.stage1ReviewedById).toBe(newKkcpId);

    // 3. KASIE_UMUM queue shows KCP unit, Staf KCP requester name, Kepala KCP Stage 1 approver name & notes
    const queueRes = await getRequests(
      buildTestRequest("/api/requests?status=MENUNGGU_PERSETUJUAN_TAHAP_2", {
        cookieToken: kasieUmumBnaToken,
      })
    );
    expect(queueRes.status).toBe(200);
    const queueJson = (await queueRes.json()) as {
      requests: Array<{
        id: string;
        stage1ReviewNotes: string | null;
        stage1ReviewedAt: string | null;
        asset: { unit: { code: string; name: string; type: string } };
        requestedBy: { name: string; role: string };
        stage1ReviewedBy: { name: string; role: string } | null;
      }>;
    };
    const queued = queueJson.requests.find((r) => r.id === created.id);
    expect(queued).toBeDefined();
    expect(queued?.asset.unit.code).toBe("KCP-LMN");
    expect(queued?.asset.unit.type).toBe("KCP");
    expect(queued?.requestedBy.name).toBe("Rina Staf KCP Lamnyong");
    expect(queued?.stage1ReviewedBy?.name).toBe("Bustami Kepala KCP Baru");
    expect(queued?.stage1ReviewNotes).toContain("Kepala KCP pengganti");
    expect(queued?.stage1ReviewedAt).not.toBeNull();

    // KASIE_OPERASIONAL, KEPALA_CABANG, KEPALA_KCP rejected on Stage 2; KASIE_UMUM other branch gets 404
    for (const tok of [kasieOpsBnaToken, kepalaCabangBnaToken, newKkcpToken]) {
      expect(
        (
          await postReview(
            buildTestRequest(`/api/requests/${created.id}/review`, {
              method: "POST",
              cookieToken: tok,
              body: { decision: "APPROVE", notes: "Bukan Kasie Umum" },
            }),
            { params: Promise.resolve({ id: created.id }) }
          )
        ).status
      ).toBe(403);
    }
    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${created.id}/review`, {
            method: "POST",
            cookieToken: kasieUmumLsmToken,
            body: { decision: "APPROVE", notes: "Cabang lain" },
          }),
          { params: Promise.resolve({ id: created.id }) }
        )
      ).status
    ).toBe(404);

    // 4. KASIE_UMUM cabang induk approves Stage 2 -> DISETUJUI
    const stage2Res = await postReview(
      buildTestRequest(`/api/requests/${created.id}/review`, {
        method: "POST",
        cookieToken: kasieUmumBnaToken,
        body: { decision: "APPROVE", notes: "Anggaran pemeliharaan KCP disetujui Kasie Umum" },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(stage2Res.status).toBe(200);
    expect(((await stage2Res.json()) as { request: { status: string } }).request.status).toBe(
      RequestStatus.DISETUJUI
    );

    // 5. ADMIN_CABANG executes -> DIEKSEKUSI + creates MaintenanceRecord + scoped audit logs
    const execRes = await postExecute(
      buildTestRequest(`/api/requests/${created.id}/execute`, {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: { notes: "Teknisi AC dijadwalkan ke KCP Lamnyong", vendorName: "CV Sejuk Aceh" },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(execRes.status).toBe(200);
    expect(((await execRes.json()) as { request: { status: string } }).request.status).toBe(
      RequestStatus.DIEKSEKUSI
    );

    const [maintRec, stage1Audit, stage2Audit, execAudit] = await Promise.all([
      prisma.maintenanceRecord.findFirst({ where: { requestId: created.id } }),
      prisma.auditLog.findFirst({ where: { entityId: created.id, action: "REQUEST_STAGE1_APPROVED" } }),
      prisma.auditLog.findFirst({ where: { entityId: created.id, action: "REQUEST_APPROVED" } }),
      prisma.auditLog.findFirst({ where: { entityId: created.id, action: "REQUEST_EXECUTED" } }),
    ]);
    expect(maintRec).not.toBeNull();
    expect(stage1Audit?.scopeBranchId).toBe(kcBnaId);
    expect(stage2Audit?.scopeBranchId).toBe(kcBnaId);
    expect(execAudit?.scopeBranchId).toBe(kcBnaId);
  });

  test("Stage 2 rejection requires notes and is visible to both STAF_KCP and KEPALA_KCP; KCP damage report follows 2-stage flow", async () => {
    const newKkcp = await prisma.user.findUniqueOrThrow({
      where: { email: "kkcp.new@demo.bankaceh.local" },
    });
    const newKkcpToken = (await createSession(prisma, newKkcp.id)).rawToken;

    // 1. Stage 2 rejection test
    const reqRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: stafKcpLmnToken,
        body: {
          type: RequestType.PEMELIHARAAN,
          assetId: assetKcp2Id,
          reason: "Penggantian head printer antrean KCP",
        },
      })
    );
    const reqId = ((await reqRes.json()) as { request: { id: string } }).request.id;

    await postReview(
      buildTestRequest(`/api/requests/${reqId}/review`, {
        method: "POST",
        cookieToken: newKkcpToken,
        body: { decision: "APPROVE", notes: "Lanjut ke Kasie Umum" },
      }),
      { params: Promise.resolve({ id: reqId }) }
    );

    // Reject without notes -> 400
    const noNotesReject = await postReview(
      buildTestRequest(`/api/requests/${reqId}/review`, {
        method: "POST",
        cookieToken: kasieUmumBnaToken,
        body: { decision: "REJECT", notes: "" },
      }),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(noNotesReject.status).toBe(400);

    // Reject with mandatory notes -> 200 DITOLAK
    const rejectRes = await postReview(
      buildTestRequest(`/api/requests/${reqId}/review`, {
        method: "POST",
        cookieToken: kasieUmumBnaToken,
        body: { decision: "REJECT", notes: "Masih dalam masa garansi vendor resmi" },
      }),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(rejectRes.status).toBe(200);

    // Visible to both STAF_KCP and KEPALA_KCP with rejection notes
    for (const tok of [stafKcpLmnToken, newKkcpToken]) {
      const listRes = await getRequests(buildTestRequest("/api/requests", { cookieToken: tok }));
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as {
        requests: Array<{ id: string; status: string; reviewNotes: string | null }>;
      };
      const found = listJson.requests.find((r) => r.id === reqId);
      expect(found?.status).toBe(RequestStatus.DITOLAK);
      expect(found?.reviewNotes).toBe("Masih dalam masa garansi vendor resmi");
    }

    // 2. KCP Damage Report -> KEPALA_KCP verifies (Stage 1) -> linked PERBAIKAN enters Stage 2 (KASIE_UMUM) -> ADMIN_CABANG executes -> complete closes damage
    const dmgRes = await postDamage(
      buildTestRequest("/api/damage-reports", {
        method: "POST",
        cookieToken: stafKcpLmnToken,
        body: {
          assetId: assetKcp2Id,
          severity: DamageSeverity.RUSAK_RINGAN,
          description: "Roller kertas printer antrean KCP aus",
        },
      })
    );
    expect(dmgRes.status).toBe(201);
    const dmgId = ((await dmgRes.json()) as { report: { id: string } }).report.id;

    const verifyRes = await postDamageVerify(
      buildTestRequest(`/api/damage-reports/${dmgId}/verify`, {
        method: "POST",
        cookieToken: newKkcpToken,
        body: {
          verifiedCondition: "RUSAK_RINGAN",
          verificationNotes: "Terverifikasi oleh Kepala KCP, teruskan ke Kasie Umum cabang",
          createFollowUpRequest: "PERBAIKAN",
        },
      }),
      { params: Promise.resolve({ id: dmgId }) }
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as {
      linkedRequest: { id: string; status: string; approvalFlow: string; stage1ReviewedById: string };
    };
    expect(verifyJson.linkedRequest.approvalFlow).toBe(ApprovalFlow.TWO_STAGE_KCP);
    expect(verifyJson.linkedRequest.status).toBe(RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_2);
    expect(verifyJson.linkedRequest.stage1ReviewedById).toBe(newKkcp.id);

    // KASIE_UMUM approves Stage 2 -> ADMIN_CABANG executes -> complete maintenance closes damage
    const s2 = await postReview(
      buildTestRequest(`/api/requests/${verifyJson.linkedRequest.id}/review`, {
        method: "POST",
        cookieToken: kasieUmumBnaToken,
        body: { decision: "APPROVE", notes: "Setuju perbaikan roller printer KCP" },
      }),
      { params: Promise.resolve({ id: verifyJson.linkedRequest.id }) }
    );
    expect(s2.status).toBe(200);

    const ex = await postExecute(
      buildTestRequest(`/api/requests/${verifyJson.linkedRequest.id}/execute`, {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: { notes: "Kirim ke vendor printer" },
      }),
      { params: Promise.resolve({ id: verifyJson.linkedRequest.id }) }
    );
    expect(ex.status).toBe(200);

    const maint = await prisma.maintenanceRecord.findFirstOrThrow({
      where: { requestId: verifyJson.linkedRequest.id },
    });
    const done = await patchMaint(
      buildTestRequest(`/api/maintenance/${maint.id}`, {
        method: "PATCH",
        cookieToken: adminCabangBnaToken,
        body: { status: "SELESAI", conditionAfter: "BAIK", cost: 450000 },
      }),
      { params: Promise.resolve({ id: maint.id }) }
    );
    expect(done.status).toBe(200);

    const closedDmg = await prisma.damageReport.findUniqueOrThrow({ where: { id: dmgId } });
    expect(closedDmg.status).toBe("SELESAI");
  });

  test("Branch & HQ PERBAIKAN/PEMELIHARAAN approved by EITHER KASIE_UMUM or KASIE_OPERASIONAL (not Kepala) with CAS concurrency; MUTASI/PENGHAPUSAN by Kepala; direct TERJADWAL preserved", async () => {
    // 1. Branch PERBAIKAN: KEPALA_CABANG rejected (403); two simultaneous approvals by KASIE_UMUM & KASIE_OPERASIONAL -> 1 wins (200), 1 loses (409)!
    const branchReqRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: adminCabangBnaToken,
        body: {
          type: RequestType.PERBAIKAN,
          assetId: assetKcId,
          reason: "Sensor UV mesin hitung uang cabang perlu kalibrasi",
        },
      })
    );
    expect(branchReqRes.status).toBe(201);
    const branchReqId = ((await branchReqRes.json()) as { request: { id: string } }).request.id;

    // KEPALA_CABANG cannot approve PERBAIKAN
    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${branchReqId}/review`, {
            method: "POST",
            cookieToken: kepalaCabangBnaToken,
            body: { decision: "APPROVE", notes: "Kepala tidak boleh setujui perbaikan" },
          }),
          { params: Promise.resolve({ id: branchReqId }) }
        )
      ).status
    ).toBe(403);

    // Concurrent approval by KASIE_UMUM and KASIE_OPERASIONAL -> strictly ONE 200 and ONE 409
    const [r1, r2] = await Promise.all([
      postReview(
        buildTestRequest(`/api/requests/${branchReqId}/review`, {
          method: "POST",
          cookieToken: kasieUmumBnaToken,
          body: { decision: "APPROVE", notes: "Setuju Kasie Umum" },
        }),
        { params: Promise.resolve({ id: branchReqId }) }
      ),
      postReview(
        buildTestRequest(`/api/requests/${branchReqId}/review`, {
          method: "POST",
          cookieToken: kasieOpsBnaToken,
          body: { decision: "APPROVE", notes: "Setuju Kasie Operasional" },
        }),
        { params: Promise.resolve({ id: branchReqId }) }
      ),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // 2. HQ PEMELIHARAAN: KEPALA_BAGIAN rejected (403); KASIE_OPERASIONAL HQ approves (200); ADMIN_ASET executes (200)
    const hqReqRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: adminPusatToken,
        body: {
          type: RequestType.PEMELIHARAAN,
          assetId: assetHpId,
          reason: "Upgrade firmware RAID server pusat",
        },
      })
    );
    expect(hqReqRes.status).toBe(201);
    const hqReqId = ((await hqReqRes.json()) as { request: { id: string } }).request.id;

    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${hqReqId}/review`, {
            method: "POST",
            cookieToken: kabagToken,
            body: { decision: "APPROVE", notes: "Kabag tidak boleh setujui pemeliharaan" },
          }),
          { params: Promise.resolve({ id: hqReqId }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${hqReqId}/review`, {
            method: "POST",
            cookieToken: kasieOpsHqToken,
            body: { decision: "APPROVE", notes: "Disetujui Kasie Operasional Pusat" },
          }),
          { params: Promise.resolve({ id: hqReqId }) }
        )
      ).status
    ).toBe(200);

    expect(
      (
        await postExecute(
          buildTestRequest(`/api/requests/${hqReqId}/execute`, {
            method: "POST",
            cookieToken: adminPusatToken,
            body: { notes: "Eksekusi pemeliharaan server" },
          }),
          { params: Promise.resolve({ id: hqReqId }) }
        )
      ).status
    ).toBe(200);

    // 3. MUTASI / PENGHAPUSAN: approved by Kepala (KEPALA_BAGIAN at HQ, KEPALA_CABANG at branch), NOT Kasie
    const hqMutRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: adminPusatToken,
        body: {
          type: RequestType.MUTASI,
          assetId: assetHpId,
          reason: "Pemindahan server ke rak cadangan TI",
          toUnitId: kpTiId,
          toLocationId: locServerId,
          toHolder: "Tim TI Baru",
        },
      })
    );
    const hqMutId = ((await hqMutRes.json()) as { request: { id: string } }).request.id;

    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${hqMutId}/review`, {
            method: "POST",
            cookieToken: kasieUmumHqToken,
            body: { decision: "APPROVE", notes: "Kasie tidak boleh setujui mutasi" },
          }),
          { params: Promise.resolve({ id: hqMutId }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await postReview(
          buildTestRequest(`/api/requests/${hqMutId}/review`, {
            method: "POST",
            cookieToken: kabagToken,
            body: { decision: "APPROVE", notes: "Disetujui Kepala Bagian" },
          }),
          { params: Promise.resolve({ id: hqMutId }) }
        )
      ).status
    ).toBe(200);

    // 4. Direct preventive TERJADWAL maintenance allowed for ADMIN_CABANG & ADMIN_ASET, forbidden for STAF_KCP
    expect(
      (
        await postMaint(
          buildTestRequest("/api/maintenance", {
            method: "POST",
            cookieToken: adminCabangBnaToken,
            body: {
              assetId: assetKcpId,
              type: MaintenanceType.TERJADWAL,
              scheduledDate: "2026-12-30",
              description: "Preventif langsung oleh Admin Cabang",
              cost: 300000,
            },
          })
        )
      ).status
    ).toBe(201);

    expect(
      (
        await postMaint(
          buildTestRequest("/api/maintenance", {
            method: "POST",
            cookieToken: stafKcpLmnToken,
            body: {
              assetId: assetKcpId,
              type: MaintenanceType.TERJADWAL,
              scheduledDate: "2026-12-30",
              description: "Staf KCP harus lewat alur persetujuan",
              cost: 0,
            },
          })
        )
      ).status
    ).toBe(403);
  });
});
