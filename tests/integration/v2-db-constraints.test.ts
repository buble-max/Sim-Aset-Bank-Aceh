import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import {
  ApprovalFlow,
  PrismaClient,
  RequestStatus,
  RequestType,
  UnitType,
  UserAccountStatus,
  UserRole,
} from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { hashPassword } from "../../src/infrastructure/auth/password";
import { createTestAppPrisma, getTestDbUrls, resetTestDatabase } from "../helpers/test-db";

function runAsync<T>(fn: () => PromiseLike<T>): Promise<T> {
  return Promise.resolve().then(fn);
}

describe("Task 11 — Additive V2 Schema, Partial Unique Indexes & SoD DB Constraints (asset_bank_test)", () => {
  let appPrisma: PrismaClient;
  let ownerSql: SQL;
  let appSql: SQL;
  let passwordHash: string;

  beforeAll(async () => {
    await resetTestDatabase();
    const { appUrl, migrationUrl } = getTestDbUrls();
    appPrisma = createTestAppPrisma();
    ownerSql = new SQL({ url: migrationUrl, max: 1 });
    appSql = new SQL({ url: appUrl, max: 1 });
    await runDemoSeed(appPrisma);
    passwordHash = await hashPassword("DemoBank2026!");
  }, 60_000);

  afterAll(async () => {
    await appPrisma?.$disconnect();
    await ownerSql?.close();
    await appSql?.close();
  });

  test("supports KCP unit under KANTOR_CABANG and all 6 new branch/KCP roles", async () => {
    const kc = await appPrisma.unit.create({
      data: {
        code: "KC-TEST-01",
        name: "KC Pengujian Constraint 01",
        type: UnitType.KANTOR_CABANG,
        address: "Jl. Contoh Cabang Uji No. 1",
      },
    });

    const kcp = await appPrisma.unit.create({
      data: {
        code: "KCP-TEST-01",
        name: "KCP Pengujian 01",
        type: UnitType.KCP,
        parentUnitId: kc.id,
        address: "Jl. Contoh KCP No. 1",
      },
    });
    expect(kcp.type).toBe(UnitType.KCP);
    expect(kcp.parentUnitId).toBe(kc.id);

    const adminCabang = await appPrisma.user.create({
      data: {
        nip: "T11-AC-001",
        name: "Admin Cabang Test",
        email: "t11-ac@demo.bankaceh.local",
        passwordHash,
        role: UserRole.ADMIN_CABANG,
        unitId: kc.id,
      },
    });
    expect(adminCabang.role).toBe(UserRole.ADMIN_CABANG);
    expect(adminCabang.accountStatus).toBe(UserAccountStatus.AKTIF);

    // Second active ADMIN_CABANG in same branch must violate partial unique index
    await expect(
      runAsync(() =>
        appPrisma.user.create({
          data: {
            nip: "T11-AC-002",
            name: "Admin Cabang Duplikat",
            email: "t11-ac2@demo.bankaceh.local",
            passwordHash,
            role: UserRole.ADMIN_CABANG,
            unitId: kc.id,
          },
        })
      )
    ).rejects.toThrow(/uq_users_one_active_admin_cabang_per_unit|unique constraint/i);

    // KASIE_UMUM & KASIE_OPERASIONAL can coexist in same branch
    const kasieUmum = await appPrisma.user.create({
      data: {
        nip: "T11-KU-001",
        name: "Kasie Umum Test",
        email: "t11-ku@demo.bankaceh.local",
        passwordHash,
        role: UserRole.KASIE_UMUM,
        unitId: kc.id,
      },
    });
    const kasieOps = await appPrisma.user.create({
      data: {
        nip: "T11-KO-001",
        name: "Kasie Operasional Test",
        email: "t11-ko@demo.bankaceh.local",
        passwordHash,
        role: UserRole.KASIE_OPERASIONAL,
        unitId: kc.id,
      },
    });
    expect(kasieUmum.id).toBeDefined();
    expect(kasieOps.id).toBeDefined();
  });

  test("allows MENUNGGU_AKTIVASI KEPALA_CABANG/KEPALA_KCP alongside active incumbent and enforces atomic handoff + single STAF_KCP", async () => {
    const kc = await appPrisma.unit.findUniqueOrThrow({ where: { code: "KC-TEST-01" } });
    const kcp = await appPrisma.unit.findUniqueOrThrow({ where: { code: "KCP-TEST-01" } });
    const adminPusat = await appPrisma.user.findUniqueOrThrow({
      where: { email: "admin@demo.bankaceh.local" },
    });
    const adminCabang = await appPrisma.user.findUniqueOrThrow({
      where: { email: "t11-ac@demo.bankaceh.local" },
    });

    // Active incumbent KEPALA_CABANG
    const kcOld = await appPrisma.user.create({
      data: {
        nip: "T11-KPC-001",
        name: "Kepala Cabang Lama",
        email: "t11-kpc-old@demo.bankaceh.local",
        passwordHash,
        role: UserRole.KEPALA_CABANG,
        unitId: kc.id,
        isActive: true,
        accountStatus: UserAccountStatus.AKTIF,
      },
    });

    // Second ACTIVE KEPALA_CABANG must fail partial unique index
    await expect(
      runAsync(() =>
        appPrisma.user.create({
          data: {
            nip: "T11-KPC-DUP",
            name: "Kepala Cabang Aktif Duplikat",
            email: "t11-kpc-dup@demo.bankaceh.local",
            passwordHash,
            role: UserRole.KEPALA_CABANG,
            unitId: kc.id,
            isActive: true,
            accountStatus: UserAccountStatus.AKTIF,
          },
        })
      )
    ).rejects.toThrow(/uq_users_one_active_kepala_cabang_per_unit|unique constraint/i);

    // New KEPALA_CABANG in MENUNGGU_AKTIVASI may coexist with active incumbent (zero-gap handoff)
    const kcNew = await appPrisma.user.create({
      data: {
        nip: "T11-KPC-002",
        name: "Kepala Cabang Baru (Pending)",
        email: "t11-kpc-new@demo.bankaceh.local",
        passwordHash,
        role: UserRole.KEPALA_CABANG,
        unitId: kc.id,
        isActive: false,
        accountStatus: UserAccountStatus.MENUNGGU_AKTIVASI,
        createdById: adminCabang.id,
      },
    });
    expect(kcNew.accountStatus).toBe(UserAccountStatus.MENUNGGU_AKTIVASI);

    // DB constraint rejects activator === creator
    await expect(
      runAsync(() =>
        appPrisma.user.update({
          where: { id: kcNew.id },
          data: {
            activatedById: adminCabang.id,
            activatedAt: new Date(),
          },
        })
      )
    ).rejects.toThrow(/chk_users_activator_not_creator|check constraint/i);

    // Atomic handoff: deactivate incumbent + activate replacement by Admin Pusat in one transaction
    await appPrisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: kcOld.id },
        data: { isActive: false, accountStatus: UserAccountStatus.NONAKTIF },
      });
      await tx.user.update({
        where: { id: kcNew.id },
        data: {
          isActive: true,
          accountStatus: UserAccountStatus.AKTIF,
          activatedById: adminPusat.id,
          activatedAt: new Date(),
        },
      });
    });

    const refreshedNew = await appPrisma.user.findUniqueOrThrow({ where: { id: kcNew.id } });
    const refreshedOld = await appPrisma.user.findUniqueOrThrow({ where: { id: kcOld.id } });
    expect(refreshedNew.isActive).toBe(true);
    expect(refreshedNew.accountStatus).toBe(UserAccountStatus.AKTIF);
    expect(refreshedNew.activatedById).toBe(adminPusat.id);
    expect(refreshedOld.isActive).toBe(false);
    expect(refreshedOld.accountStatus).toBe(UserAccountStatus.NONAKTIF);

    // KEPALA_KCP: active + pending coexist; two active rejected
    await appPrisma.user.create({
      data: {
        nip: "T11-KKCP-001",
        name: "Kepala KCP Lama",
        email: "t11-kkcp-old@demo.bankaceh.local",
        passwordHash,
        role: UserRole.KEPALA_KCP,
        unitId: kcp.id,
        isActive: true,
        accountStatus: UserAccountStatus.AKTIF,
      },
    });

    const kkcpPending = await appPrisma.user.create({
      data: {
        nip: "T11-KKCP-002",
        name: "Kepala KCP Baru",
        email: "t11-kkcp-new@demo.bankaceh.local",
        passwordHash,
        role: UserRole.KEPALA_KCP,
        unitId: kcp.id,
        isActive: false,
        accountStatus: UserAccountStatus.MENUNGGU_AKTIVASI,
        createdById: adminCabang.id,
      },
    });
    expect(kkcpPending.accountStatus).toBe(UserAccountStatus.MENUNGGU_AKTIVASI);

    await expect(
      runAsync(() =>
        appPrisma.user.create({
          data: {
            nip: "T11-KKCP-DUP",
            name: "Kepala KCP Aktif Duplikat",
            email: "t11-kkcp-dup@demo.bankaceh.local",
            passwordHash,
            role: UserRole.KEPALA_KCP,
            unitId: kcp.id,
            isActive: true,
            accountStatus: UserAccountStatus.AKTIF,
          },
        })
      )
    ).rejects.toThrow(/uq_users_one_active_kepala_kcp_per_unit|unique constraint/i);

    // STAF_KCP: max 1 active per KCP
    await appPrisma.user.create({
      data: {
        nip: "T11-SKCP-001",
        name: "Staf KCP 1",
        email: "t11-skcp-1@demo.bankaceh.local",
        passwordHash,
        role: UserRole.STAF_KCP,
        unitId: kcp.id,
        isActive: true,
        accountStatus: UserAccountStatus.AKTIF,
      },
    });

    await expect(
      runAsync(() =>
        appPrisma.user.create({
          data: {
            nip: "T11-SKCP-002",
            name: "Staf KCP 2 Duplikat",
            email: "t11-skcp-2@demo.bankaceh.local",
            passwordHash,
            role: UserRole.STAF_KCP,
            unitId: kcp.id,
            isActive: true,
            accountStatus: UserAccountStatus.AKTIF,
          },
        })
      )
    ).rejects.toThrow(/uq_users_one_active_staf_kcp_per_unit|unique constraint/i);
  });

  test("enforces 2-stage workflow SoD constraints on asset_requests and supports photo metadata & scoped append-only audit_logs", async () => {
    const kc = await appPrisma.unit.findUniqueOrThrow({ where: { code: "KC-TEST-01" } });
    const kcBna = await appPrisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } });
    const kcp = await appPrisma.unit.findUniqueOrThrow({ where: { code: "KCP-TEST-01" } });
    const asset = await appPrisma.asset.findFirstOrThrow({ where: { unitId: kcBna.id } });
    const stafKcp = await appPrisma.user.findUniqueOrThrow({
      where: { email: "t11-skcp-1@demo.bankaceh.local" },
    });
    const kepalaKcp = await appPrisma.user.findUniqueOrThrow({
      where: { email: "t11-kkcp-old@demo.bankaceh.local" },
    });

    // Photo metadata columns writable by app role
    const updatedAsset = await appPrisma.asset.update({
      where: { id: asset.id },
      data: {
        photoStorageKey: "a".repeat(32) + ".webp",
        photoMimeType: "image/webp",
        photoUpdatedAt: new Date(),
      },
    });
    expect(updatedAsset.photoStorageKey).toBe("a".repeat(32) + ".webp");

    // Stage 1 reviewer === requester must fail
    await expect(
      runAsync(() =>
        appPrisma.assetRequest.create({
          data: {
            requestNumber: "REQ-PML-2026-9001",
            type: RequestType.PEMELIHARAAN,
            assetId: asset.id,
            status: RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_2,
            approvalFlow: ApprovalFlow.TWO_STAGE_KCP,
            requestedById: stafKcp.id,
            stage1ReviewedById: stafKcp.id,
            reason: "Stage 1 self approval must fail",
          },
        })
      )
    ).rejects.toThrow(/chk_asset_requests_stage1_reviewer_not_requester|check constraint/i);

    // Stage 2 reviewer === Stage 1 reviewer must fail
    await expect(
      runAsync(() =>
        appPrisma.assetRequest.create({
          data: {
            requestNumber: "REQ-PML-2026-9002",
            type: RequestType.PEMELIHARAAN,
            assetId: asset.id,
            status: RequestStatus.DISETUJUI,
            approvalFlow: ApprovalFlow.TWO_STAGE_KCP,
            requestedById: stafKcp.id,
            stage1ReviewedById: kepalaKcp.id,
            reviewedById: kepalaKcp.id,
            reason: "Stage 2 same as stage 1 must fail",
          },
        })
      )
    ).rejects.toThrow(/chk_asset_requests_stage2_reviewer_not_stage1|check constraint/i);

    // Executor === Stage 1 reviewer must fail
    await expect(
      runAsync(() =>
        appPrisma.assetRequest.create({
          data: {
            requestNumber: "REQ-PML-2026-9003",
            type: RequestType.PEMELIHARAAN,
            assetId: asset.id,
            status: RequestStatus.DIEKSEKUSI,
            approvalFlow: ApprovalFlow.TWO_STAGE_KCP,
            requestedById: stafKcp.id,
            stage1ReviewedById: kepalaKcp.id,
            executedById: kepalaKcp.id,
            reason: "Executor same as stage 1 reviewer must fail",
          },
        })
      )
    ).rejects.toThrow(/chk_asset_requests_executor_not_stage1|check constraint/i);

    // Scoped audit_logs INSERT succeeds, while UPDATE/DELETE/TRUNCATE remain forbidden
    const scopedLog = await appPrisma.auditLog.create({
      data: {
        actorId: stafKcp.id,
        actorLabel: "Staf KCP 1",
        action: "TEST_SCOPED_AUDIT",
        entityType: "ASSET",
        entityId: asset.id,
        summary: "Test scoped branch/unit audit log",
        scopeUnitId: kcp.id,
        scopeBranchId: kc.id,
      },
    });
    expect(scopedLog.scopeBranchId).toBe(kc.id);
    expect(scopedLog.scopeUnitId).toBe(kcp.id);

    await expect(
      ownerSql.unsafe(`UPDATE public.audit_logs SET scope_branch_id = NULL WHERE id = '${scopedLog.id}'`)
    ).rejects.toThrow(/append-only/i);
    await expect(
      appSql.unsafe(`UPDATE public.audit_logs SET summary = 'tamper'`)
    ).rejects.toThrow(/permission denied|append-only/i);
    await expect(
      appSql.unsafe(`DELETE FROM public.audit_logs`)
    ).rejects.toThrow(/permission denied|append-only/i);
    await expect(
      ownerSql.unsafe(`TRUNCATE TABLE public.audit_logs`)
    ).rejects.toThrow(/append-only/i);
  });
});
