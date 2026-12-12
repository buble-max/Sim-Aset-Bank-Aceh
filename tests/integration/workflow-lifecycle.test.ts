import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MaintenanceType, RequestStatus, RequestType, UserRole } from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { hashPassword } from "@/infrastructure/auth/password";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 8 — Damage Reports, 3-Stage Strict Workflow, Concurrency CAS & Maintenance (asset_bank_test)", () => {
  let adminToken = "";
  let stafToken = "";
  let kabagToken = "";
  let kasieKcToken = "";
  let kepalaKcToken = "";
  let auditorToken = "";
  let kabagId = "";
  let stafId = "";
  let kpTiUnitId = "";
  let locTiWorkId = "";
  let kpTiAssetId = "";
  let kcAssetId = "";
  let kcPrinterId = "";
  let kcOldPcId = "";

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;
  let getDamages: typeof import("@/app/api/damage-reports/route").GET;
  let postDamage: typeof import("@/app/api/damage-reports/route").POST;
  let verifyDamage: typeof import("@/app/api/damage-reports/[id]/verify/route").POST;
  let postRequest: typeof import("@/app/api/requests/route").POST;
  let reviewRequest: typeof import("@/app/api/requests/[id]/review/route").POST;
  let executeRequest: typeof import("@/app/api/requests/[id]/execute/route").POST;
  let cancelRequest: typeof import("@/app/api/requests/[id]/cancel/route").POST;
  let postMaintenance: typeof import("@/app/api/maintenance/route").POST;
  let patchMaintenance: typeof import("@/app/api/maintenance/[id]/route").PATCH;

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;
    getDamages = (await import("@/app/api/damage-reports/route")).GET;
    postDamage = (await import("@/app/api/damage-reports/route")).POST;
    verifyDamage = (await import("@/app/api/damage-reports/[id]/verify/route")).POST;
    postRequest = (await import("@/app/api/requests/route")).POST;
    reviewRequest = (await import("@/app/api/requests/[id]/review/route")).POST;
    executeRequest = (await import("@/app/api/requests/[id]/execute/route")).POST;
    cancelRequest = (await import("@/app/api/requests/[id]/cancel/route")).POST;
    postMaintenance = (await import("@/app/api/maintenance/route")).POST;
    patchMaintenance = (await import("@/app/api/maintenance/[id]/route")).PATCH;

    await runDemoSeed(prisma);

    const [admin, staf, kabag, auditor, kpTi, kcBna, locTi, kpAsset, kcAsset, kcPrinter, kcOldPc] =
      await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "kabag@demo.bankaceh.local" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
        prisma.unit.findUniqueOrThrow({ where: { code: "KP-TI" } }),
        prisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } }),
        prisma.location.findFirstOrThrow({ where: { code: "R-TI-02" } }),
        prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2024-0001" } }),
        prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2025-0001" } }),
        prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2025-0002" } }),
        prisma.asset.findUniqueOrThrow({ where: { assetCode: "BAS-ELK-2022-0001" } }),
      ]);

    const pwHash = await hashPassword("DemoBank2026!");
    const [kasieKc, kepalaKc] = await Promise.all([
      prisma.user.create({
        data: {
          nip: "T8-KU-KC",
          name: "Kasie Umum Cabang",
          email: "t8.ku@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.KASIE_UMUM,
          unitId: kcBna.id,
        },
      }),
      prisma.user.create({
        data: {
          nip: "T8-KPC-KC",
          name: "Kepala Cabang Banda Aceh",
          email: "t8.kpc@demo.bankaceh.local",
          passwordHash: pwHash,
          role: UserRole.KEPALA_CABANG,
          unitId: kcBna.id,
        },
      }),
    ]);

    kabagId = kabag.id;
    stafId = staf.id;
    kpTiUnitId = kpTi.id;
    locTiWorkId = locTi.id;
    kpTiAssetId = kpAsset.id;
    kcAssetId = kcAsset.id;
    kcPrinterId = kcPrinter.id;
    kcOldPcId = kcOldPc.id;

    adminToken = (await createSession(prisma, admin.id)).rawToken;
    stafToken = (await createSession(prisma, staf.id)).rawToken;
    kabagToken = (await createSession(prisma, kabag.id)).rawToken;
    kasieKcToken = (await createSession(prisma, kasieKc.id)).rawToken;
    kepalaKcToken = (await createSession(prisma, kepalaKc.id)).rawToken;
    auditorToken = (await createSession(prisma, auditor.id)).rawToken;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("rejects unauthenticated (401), wrong role (403), missing/evil Origin CSRF (403), and cross-unit STAF_UNIT (403)", async () => {
    // Unauthenticated
    expect(
      (
        await postDamage(
          buildTestRequest("/api/damage-reports", {
            method: "POST",
            body: { assetId: kcAssetId, severity: "RUSAK_RINGAN", description: "Tidak login" },
          })
        )
      ).status
    ).toBe(401);

    // Wrong role (AUDITOR & KEPALA_BAGIAN cannot submit damage/requests)
    for (const token of [auditorToken, kabagToken]) {
      expect(
        (
          await postDamage(
            buildTestRequest("/api/damage-reports", {
              method: "POST",
              cookieToken: token,
              body: { assetId: kcAssetId, severity: "RUSAK_RINGAN", description: "Role salah" },
            })
          )
        ).status
      ).toBe(403);

      expect(
        (
          await postRequest(
            buildTestRequest("/api/requests", {
              method: "POST",
              cookieToken: token,
              body: { type: "PERBAIKAN", assetId: kcAssetId, reason: "Role tidak boleh mengajukan" },
            })
          )
        ).status
      ).toBe(403);
    }

    // Missing Origin (CSRF)
    expect(
      (
        await postRequest(
          buildTestRequest("/api/requests", {
            method: "POST",
            cookieToken: adminToken,
            origin: null,
            body: { type: "PERBAIKAN", assetId: kcAssetId, reason: "Tanpa header origin" },
          })
        )
      ).status
    ).toBe(403);

    // STAF_UNIT (KC-BNA) trying to report damage or submit request for KP-TI asset -> anti-enumeration 404
    const crossDamage = await postDamage(
      buildTestRequest("/api/damage-reports", {
        method: "POST",
        cookieToken: stafToken,
        body: {
          assetId: kpTiAssetId,
          severity: "RUSAK_RINGAN",
          description: "Lapor aset unit lain harus ditolak",
        },
      })
    );
    const missingDamage = await postDamage(
      buildTestRequest("/api/damage-reports", {
        method: "POST",
        cookieToken: stafToken,
        body: {
          assetId: "c_nonexistent_asset_001",
          severity: "RUSAK_RINGAN",
          description: "Lapor aset fiktif",
        },
      })
    );
    expect(crossDamage.status).toBe(404);
    expect(missingDamage.status).toBe(404);
    expect(await crossDamage.text()).toBe(await missingDamage.text());

    const crossReq = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: stafToken,
        body: {
          type: "PERBAIKAN",
          assetId: kpTiAssetId,
          reason: "Pengajuan aset unit lain harus ditolak",
        },
      })
    );
    const missingReq = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: stafToken,
        body: {
          type: "PERBAIKAN",
          assetId: "c_nonexistent_asset_001",
          reason: "Pengajuan aset fiktif",
        },
      })
    );
    expect(crossReq.status).toBe(404);
    expect(missingReq.status).toBe(404);
    expect(await crossReq.text()).toBe(await missingReq.text());

    // STAF_UNIT GET /api/damage-reports returns ONLY KC-BNA reports
    const listDmg = await getDamages(buildTestRequest("/api/damage-reports", { cookieToken: stafToken }));
    expect(listDmg.status).toBe(200);
    const dmgJson = (await listDmg.json()) as { reports: Array<{ asset: { unit: { code: string } } }> };
    expect(dmgJson.reports.every((r) => r.asset.unit.code === "KC-BNA")).toBe(true);
  });

  test("damage report does NOT mutate asset condition until verified; verification links PERBAIKAN request and full repair closes damage report", async () => {
    // 1. Staf reports damage on BAIK asset (kcAssetId)
    const beforeAsset = await prisma.asset.findUniqueOrThrow({ where: { id: kcAssetId } });
    expect(beforeAsset.condition).toBe("BAIK");

    const createDmg = await postDamage(
      buildTestRequest("/api/damage-reports", {
        method: "POST",
        cookieToken: stafToken,
        body: {
          assetId: kcAssetId,
          severity: "RUSAK_RINGAN",
          description: "Sensor penghitung uang kadang meleset pada uang kertas lama",
        },
      })
    );
    expect(createDmg.status).toBe(201);
    const damageId = ((await createDmg.json()) as { report: { id: string } }).report.id;

    // Asset condition MUST remain BAIK before verification
    const afterReportAsset = await prisma.asset.findUniqueOrThrow({ where: { id: kcAssetId } });
    expect(afterReportAsset.condition).toBe("BAIK");

    // Non-admin cannot verify
    expect(
      (
        await verifyDamage(
          buildTestRequest(`/api/damage-reports/${damageId}/verify`, {
            method: "POST",
            cookieToken: stafToken,
            body: { verifiedCondition: "RUSAK_RINGAN", verificationNotes: "Coba verifikasi" },
          }),
          { params: Promise.resolve({ id: damageId }) }
        )
      ).status
    ).toBe(403);

    // 2. Admin verifies -> updates asset condition, logs DAMAGE_VERIFIED, creates linked PERBAIKAN request
    const verRes = await verifyDamage(
      buildTestRequest(`/api/damage-reports/${damageId}/verify`, {
        method: "POST",
        cookieToken: adminToken,
        body: {
          verifiedCondition: "RUSAK_RINGAN",
          verificationNotes: "Sensor optik perlu kalibrasi vendor resmi",
          createFollowUpRequest: "PERBAIKAN",
        },
      }),
      { params: Promise.resolve({ id: damageId }) }
    );
    expect(verRes.status).toBe(200);
    const verJson = (await verRes.json()) as {
      report: { status: string };
      linkedRequest: { id: string; status: string };
    };
    expect(verJson.report.status).toBe("DITINDAKLANJUTI");
    expect(verJson.linkedRequest.status).toBe("MENUNGGU_PERSETUJUAN");

    const afterVerifyAsset = await prisma.asset.findUniqueOrThrow({ where: { id: kcAssetId } });
    expect(afterVerifyAsset.condition).toBe("RUSAK_RINGAN");

    // Duplicate verify rejected with 409
    const dupVerify = await verifyDamage(
      buildTestRequest(`/api/damage-reports/${damageId}/verify`, {
        method: "POST",
        cookieToken: adminToken,
        body: { verifiedCondition: "RUSAK_BERAT", verificationNotes: "Verifikasi ganda" },
      }),
      { params: Promise.resolve({ id: damageId }) }
    );
    expect(dupVerify.status).toBe(409);

    const repairReqId = verJson.linkedRequest.id;

    // 3. Stage-skip blocked: Admin cannot execute MENUNGGU_PERSETUJUAN before Kepala Bagian approval
    const skipStage = await executeRequest(
      buildTestRequest(`/api/requests/${repairReqId}/execute`, {
        method: "POST",
        cookieToken: adminToken,
        body: { notes: "Coba lompat tahap persetujuan" },
      }),
      { params: Promise.resolve({ id: repairReqId }) }
    );
    expect(skipStage.status).toBe(409);

    // Admin cannot approve own request
    const adminApprove = await reviewRequest(
      buildTestRequest(`/api/requests/${repairReqId}/review`, {
        method: "POST",
        cookieToken: adminToken,
        body: { decision: "APPROVE", notes: "Coba setujui sendiri" },
      }),
      { params: Promise.resolve({ id: repairReqId }) }
    );
    expect(adminApprove.status).toBe(403);

    // 4. Kasie Umum approves PERBAIKAN (V2 rule) -> Admin executes -> Maintenance created -> Completing maintenance restores asset & closes damage report
    const approveRes = await reviewRequest(
      buildTestRequest(`/api/requests/${repairReqId}/review`, {
        method: "POST",
        cookieToken: kasieKcToken,
        body: { decision: "APPROVE", notes: "Disetujui kalibrasi vendor" },
      }),
      { params: Promise.resolve({ id: repairReqId }) }
    );
    expect(approveRes.status).toBe(200);

    const execRes = await executeRequest(
      buildTestRequest(`/api/requests/${repairReqId}/execute`, {
        method: "POST",
        cookieToken: adminToken,
        body: { notes: "Dikirim ke vendor Glory", vendorName: "PT Mitra Glory" },
      }),
      { params: Promise.resolve({ id: repairReqId }) }
    );
    expect(execRes.status).toBe(200);

    const inRepairAsset = await prisma.asset.findUniqueOrThrow({ where: { id: kcAssetId } });
    expect(inRepairAsset.status).toBe("DALAM_PERBAIKAN");

    const maint = await prisma.maintenanceRecord.findFirstOrThrow({
      where: { requestId: repairReqId },
    });
    expect(maint.type).toBe("PERBAIKAN");
    expect(maint.status).toBe("DALAM_PROSES");

    const finishMaint = await patchMaintenance(
      buildTestRequest(`/api/maintenance/${maint.id}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { status: "SELESAI", cost: 1750000, conditionAfter: "BAIK" },
      }),
      { params: Promise.resolve({ id: maint.id }) }
    );
    expect(finishMaint.status).toBe(200);

    // Mutating completed maintenance again must return 409
    const mutateFinalMaint = await patchMaintenance(
      buildTestRequest(`/api/maintenance/${maint.id}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { status: "DIBATALKAN" },
      }),
      { params: Promise.resolve({ id: maint.id }) }
    );
    expect(mutateFinalMaint.status).toBe(409);

    const restoredAsset = await prisma.asset.findUniqueOrThrow({ where: { id: kcAssetId } });
    expect(restoredAsset.status).toBe("AKTIF");
    expect(restoredAsset.condition).toBe("BAIK");

    const closedDamage = await prisma.damageReport.findUniqueOrThrow({ where: { id: damageId } });
    expect(closedDamage.status).toBe("SELESAI");
  });

  test("concurrency CAS: two simultaneous approvals and two simultaneous executions allow strictly ONE winner (200) and ONE conflict (409)", async () => {
    // Submit a MUTASI request
    const subRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: adminToken,
        body: {
          type: "MUTASI",
          assetId: kcPrinterId,
          toUnitId: kpTiUnitId,
          toLocationId: locTiWorkId,
          toHolder: "Tim Support TI (Dummy)",
          reason: "Pemindahan printer untuk uji konkurensi mutasi",
        },
      })
    );
    expect(subRes.status).toBe(201);
    const reqId = ((await subRes.json()) as { request: { id: string } }).request.id;

    // Concurrent APPROVAL race by KEPALA_CABANG on branch MUTASI: 2 parallel APPROVE calls -> strictly 1 x 200 and 1 x 409
    const [revA, revB] = await Promise.all([
      reviewRequest(
        buildTestRequest(`/api/requests/${reqId}/review`, {
          method: "POST",
          cookieToken: kepalaKcToken,
          body: { decision: "APPROVE", notes: "Persetujuan A" },
        }),
        { params: Promise.resolve({ id: reqId }) }
      ),
      reviewRequest(
        buildTestRequest(`/api/requests/${reqId}/review`, {
          method: "POST",
          cookieToken: kepalaKcToken,
          body: { decision: "APPROVE", notes: "Persetujuan B" },
        }),
        { params: Promise.resolve({ id: reqId }) }
      ),
    ]);
    expect([revA.status, revB.status].sort()).toEqual([200, 409]);

    const approvedAudits = await prisma.auditLog.count({
      where: { action: "REQUEST_APPROVED", entityId: reqId },
    });
    expect(approvedAudits).toBe(1);

    // Concurrent EXECUTION race: 2 parallel EXECUTE calls -> strictly 1 x 200 and 1 x 409
    const [execA, execB] = await Promise.all([
      executeRequest(
        buildTestRequest(`/api/requests/${reqId}/execute`, {
          method: "POST",
          cookieToken: adminToken,
          body: { notes: "Eksekusi A" },
        }),
        { params: Promise.resolve({ id: reqId }) }
      ),
      executeRequest(
        buildTestRequest(`/api/requests/${reqId}/execute`, {
          method: "POST",
          cookieToken: adminToken,
          body: { notes: "Eksekusi B" },
        }),
        { params: Promise.resolve({ id: reqId }) }
      ),
    ]);
    expect([execA.status, execB.status].sort()).toEqual([200, 409]);

    const mutationCount = await prisma.assetMutation.count({ where: { requestId: reqId } });
    expect(mutationCount).toBe(1);

    const movedAsset = await prisma.asset.findUniqueOrThrow({ where: { id: kcPrinterId } });
    expect(movedAsset.unitId).toBe(kpTiUnitId);
    expect(movedAsset.holderName).toBe("Tim Support TI (Dummy)");

    // Attempting to alter terminal DIEKSEKUSI request -> 409
    const retryAfterDone = await reviewRequest(
      buildTestRequest(`/api/requests/${reqId}/review`, {
        method: "POST",
        cookieToken: kabagToken,
        body: { decision: "REJECT", notes: "Coba ubah status final" },
      }),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(retryAfterDone.status).toBe(409);
  });

  test("terminal DITOLAK status is immutable, maintenance PERBAIKAN direct creation is blocked, and DB constraints enforce cross-stage SoD", async () => {
    // 1. Submit and reject a disposal request -> verify DITOLAK is permanently locked
    const subRes = await postRequest(
      buildTestRequest("/api/requests", {
        method: "POST",
        cookieToken: stafToken,
        body: {
          type: "PENGHAPUSAN",
          assetId: kcOldPcId,
          reason: "Pengajuan uji penolakan kepala bagian",
        },
      })
    );
    expect(subRes.status).toBe(201);
    const reqId = ((await subRes.json()) as { request: { id: string } }).request.id;

    // Reject without notes -> 400 (by KEPALA_CABANG on branch PENGHAPUSAN)
    const badReject = await reviewRequest(
      buildTestRequest(`/api/requests/${reqId}/review`, {
        method: "POST",
        cookieToken: kepalaKcToken,
        body: { decision: "REJECT", notes: "" },
      }),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(badReject.status).toBe(400);

    // Reject with notes -> 200 (DITOLAK)
    const okReject = await reviewRequest(
      buildTestRequest(`/api/requests/${reqId}/review`, {
        method: "POST",
        cookieToken: kepalaKcToken,
        body: { decision: "REJECT", notes: "Lampirkan berita acara pengecekan TI dulu" },
      }),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(okReject.status).toBe(200);

    // Trying to approve, execute, or cancel a DITOLAK request -> all 409
    expect(
      (
        await reviewRequest(
          buildTestRequest(`/api/requests/${reqId}/review`, {
            method: "POST",
            cookieToken: kepalaKcToken,
            body: { decision: "APPROVE", notes: "Coba buka lagi" },
          }),
          { params: Promise.resolve({ id: reqId }) }
        )
      ).status
    ).toBe(409);

    expect(
      (
        await executeRequest(
          buildTestRequest(`/api/requests/${reqId}/execute`, {
            method: "POST",
            cookieToken: adminToken,
            body: { notes: "Coba eksekusi ditolak" },
          }),
          { params: Promise.resolve({ id: reqId }) }
        )
      ).status
    ).toBe(409);

    expect(
      (
        await cancelRequest(
          buildTestRequest(`/api/requests/${reqId}/cancel`, {
            method: "POST",
            cookieToken: stafToken,
            body: {},
          }),
          { params: Promise.resolve({ id: reqId }) }
        )
      ).status
    ).toBe(409);

    // 2. Direct PERBAIKAN maintenance creation via /api/maintenance is blocked (403); TERJADWAL succeeds (201)
    const directRepair = await postMaintenance(
      buildTestRequest("/api/maintenance", {
        method: "POST",
        cookieToken: adminToken,
        body: {
          assetId: kpTiAssetId,
          type: "PERBAIKAN",
          scheduledDate: "2026-12-20",
          description: "Bypass persetujuan perbaikan",
        },
      })
    );
    expect(directRepair.status).toBe(403);

    const okScheduled = await postMaintenance(
      buildTestRequest("/api/maintenance", {
        method: "POST",
        cookieToken: adminToken,
        body: {
          assetId: kpTiAssetId,
          type: "TERJADWAL",
          scheduledDate: "2026-12-29",
          vendorName: "PT Preventif TI",
          description: "Pembersihan rutin dan pengecekan suhu ruang server",
          cost: 1500000,
        },
      })
    );
    expect(okScheduled.status).toBe(201);

    // 3. DB-level cross-stage SoD constraints (migration 20261211000001)
    const sameReviewerAndExecutorAttempt = async () =>
      prisma.assetRequest.create({
        data: {
          requestNumber: "REQ-MUT-2026-8888",
          type: RequestType.MUTASI,
          assetId: kpTiAssetId,
          status: RequestStatus.DIEKSEKUSI,
          requestedById: stafId,
          reviewedById: kabagId,
          executedById: kabagId,
          reason: "Same user reviewer & executor must fail DB constraint",
        },
      });
    await expect(sameReviewerAndExecutorAttempt()).rejects.toThrow(
      /chk_asset_requests_executor_not_reviewer|check constraint/i
    );

    const directRepairDbAttempt = async () =>
      prisma.maintenanceRecord.create({
        data: {
          assetId: kpTiAssetId,
          requestId: null,
          type: MaintenanceType.PERBAIKAN,
          scheduledDate: new Date("2026-12-25"),
          description: "Repair without request_id must fail DB constraint",
          handledById: kabagId,
        },
      });
    await expect(directRepairDbAttempt()).rejects.toThrow(
      /chk_maintenance_perbaikan_requires_request|check constraint/i
    );
  });
});
