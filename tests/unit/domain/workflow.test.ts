import { describe, expect, test } from "bun:test";
import { validateWorkflowTransition } from "@/domain/workflow";

describe("validateWorkflowTransition (Strict Segregation of Duties)", () => {
  test("allows STAF_UNIT and ADMIN_ASET to submit requests, rejects AUDITOR and KEPALA_BAGIAN", () => {
    expect(
      validateWorkflowTransition({
        action: "SUBMIT",
        actorId: "u-staf",
        actorRole: "STAF_UNIT",
        requestedById: "u-staf",
        requestType: "PERBAIKAN",
        reason: "Printer passbook macet saat mencetak buku tabungan",
      })
    ).toEqual({ allowed: true, nextStatus: "MENUNGGU_PERSETUJUAN" });

    expect(
      validateWorkflowTransition({
        action: "SUBMIT",
        actorId: "u-admin",
        actorRole: "ADMIN_ASET",
        requestedById: "u-admin",
        requestType: "MUTASI",
        reason: "Pemindahan laptop ke Cabang Banda Aceh",
        mutationTarget: { toUnitId: "kc-bna", toLocationId: "loc-1", toHolder: "Cut Nadia" },
      })
    ).toEqual({ allowed: true, nextStatus: "MENUNGGU_PERSETUJUAN" });

    const auditorSubmit = validateWorkflowTransition({
      action: "SUBMIT",
      actorId: "u-aud",
      actorRole: "AUDITOR",
      requestedById: "u-aud",
      requestType: "PENGHAPUSAN",
      reason: "Aset tidak digunakan",
    });
    expect(auditorSubmit.allowed).toBe(false);
  });

  test("requires mutation target fields when submitting MUTASI", () => {
    const missingTarget = validateWorkflowTransition({
      action: "SUBMIT",
      actorId: "u-staf",
      actorRole: "STAF_UNIT",
      requestedById: "u-staf",
      requestType: "MUTASI",
      reason: "Pindah unit kerja",
    });
    expect(missingTarget.allowed).toBe(false);
  });

  test("allows only KEPALA_BAGIAN to approve/reject, and strictly forbids reviewer === requester", () => {
    const okApprove = validateWorkflowTransition({
      action: "APPROVE",
      actorId: "u-kabag",
      actorRole: "KEPALA_BAGIAN",
      requestedById: "u-admin",
      currentStatus: "MENUNGGU_PERSETUJUAN",
      notes: "Disetujui sesuai kebutuhan operasional",
    });
    expect(okApprove).toEqual({ allowed: true, nextStatus: "DISETUJUI" });

    const selfApprove = validateWorkflowTransition({
      action: "APPROVE",
      actorId: "u-kabag",
      actorRole: "KEPALA_BAGIAN",
      requestedById: "u-kabag",
      currentStatus: "MENUNGGU_PERSETUJUAN",
    });
    expect(selfApprove.allowed).toBe(false);

    const adminApprove = validateWorkflowTransition({
      action: "APPROVE",
      actorId: "u-admin",
      actorRole: "ADMIN_ASET",
      requestedById: "u-staf",
      currentStatus: "MENUNGGU_PERSETUJUAN",
    });
    expect(adminApprove.allowed).toBe(false);
  });

  test("requires rejection notes when KEPALA_BAGIAN rejects", () => {
    const noNotes = validateWorkflowTransition({
      action: "REJECT",
      actorId: "u-kabag",
      actorRole: "KEPALA_BAGIAN",
      requestedById: "u-staf",
      currentStatus: "MENUNGGU_PERSETUJUAN",
      notes: "  ",
    });
    expect(noNotes.allowed).toBe(false);

    const withNotes = validateWorkflowTransition({
      action: "REJECT",
      actorId: "u-kabag",
      actorRole: "KEPALA_BAGIAN",
      requestedById: "u-staf",
      currentStatus: "MENUNGGU_PERSETUJUAN",
      notes: "Aset masih dibutuhkan di unit asal",
    });
    expect(withNotes).toEqual({ allowed: true, nextStatus: "DITOLAK" });
  });

  test("allows only ADMIN_ASET to execute DISETUJUI requests; blocks unapproved execution", () => {
    expect(
      validateWorkflowTransition({
        action: "EXECUTE",
        actorId: "u-admin",
        actorRole: "ADMIN_ASET",
        requestedById: "u-admin",
        currentStatus: "DISETUJUI",
      })
    ).toEqual({ allowed: true, nextStatus: "DIEKSEKUSI" });

    const unapproved = validateWorkflowTransition({
      action: "EXECUTE",
      actorId: "u-admin",
      actorRole: "ADMIN_ASET",
      requestedById: "u-staf",
      currentStatus: "MENUNGGU_PERSETUJUAN",
    });
    expect(unapproved.allowed).toBe(false);

    const kabagExecute = validateWorkflowTransition({
      action: "EXECUTE",
      actorId: "u-kabag",
      actorRole: "KEPALA_BAGIAN",
      requestedById: "u-staf",
      reviewedById: "u-kabag",
      currentStatus: "DISETUJUI",
    });
    expect(kabagExecute.allowed).toBe(false);

    // Same user cannot act as both reviewer (stage 2) and executor (stage 3)
    const sameReviewerAndExecutor = validateWorkflowTransition({
      action: "EXECUTE",
      actorId: "u-dual",
      actorRole: "ADMIN_ASET",
      requestedById: "u-staf",
      reviewedById: "u-dual",
      currentStatus: "DISETUJUI",
    });
    expect(sameReviewerAndExecutor.allowed).toBe(false);
  });

  test("permanently locks terminal statuses (DITOLAK, DIEKSEKUSI, DIBATALKAN) against any transition", () => {
    for (const terminal of ["DITOLAK", "DIEKSEKUSI", "DIBATALKAN"] as const) {
      expect(
        validateWorkflowTransition({
          action: "APPROVE",
          actorId: "u-kabag",
          actorRole: "KEPALA_BAGIAN",
          requestedById: "u-staf",
          currentStatus: terminal,
        }).allowed
      ).toBe(false);

      expect(
        validateWorkflowTransition({
          action: "EXECUTE",
          actorId: "u-admin",
          actorRole: "ADMIN_ASET",
          requestedById: "u-staf",
          reviewedById: "u-kabag",
          currentStatus: terminal,
        }).allowed
      ).toBe(false);

      expect(
        validateWorkflowTransition({
          action: "CANCEL",
          actorId: "u-staf",
          actorRole: "STAF_UNIT",
          requestedById: "u-staf",
          currentStatus: terminal,
        }).allowed
      ).toBe(false);
    }
  });

  test("allows only original requester to cancel while MENUNGGU_PERSETUJUAN", () => {
    expect(
      validateWorkflowTransition({
        action: "CANCEL",
        actorId: "u-staf",
        actorRole: "STAF_UNIT",
        requestedById: "u-staf",
        currentStatus: "MENUNGGU_PERSETUJUAN",
      })
    ).toEqual({ allowed: true, nextStatus: "DIBATALKAN" });

    const otherUserCancel = validateWorkflowTransition({
      action: "CANCEL",
      actorId: "u-admin",
      actorRole: "ADMIN_ASET",
      requestedById: "u-staf",
      currentStatus: "MENUNGGU_PERSETUJUAN",
    });
    expect(otherUserCancel.allowed).toBe(false);

    const afterApprove = validateWorkflowTransition({
      action: "CANCEL",
      actorId: "u-staf",
      actorRole: "STAF_UNIT",
      requestedById: "u-staf",
      currentStatus: "DISETUJUI",
    });
    expect(afterApprove.allowed).toBe(false);
  });

  test("enforces 2-stage KCP approval (STAF_KCP -> KEPALA_KCP -> KASIE_UMUM -> ADMIN_CABANG)", () => {
    expect(
      validateWorkflowTransition({
        action: "SUBMIT",
        actorId: "u-staf-kcp",
        actorRole: "STAF_KCP",
        requestedById: "u-staf-kcp",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KCP",
        reason: "Servis berkala AC ruang layanan KCP",
      })
    ).toEqual({
      allowed: true,
      nextStatus: "MENUNGGU_PERSETUJUAN_TAHAP_1",
      approvalFlow: "TWO_STAGE_KCP",
    });

    // Stage 1: only KEPALA_KCP
    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kasie-umum",
        actorRole: "KASIE_UMUM",
        requestedById: "u-staf-kcp",
        currentStatus: "MENUNGGU_PERSETUJUAN_TAHAP_1",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KCP",
      }).allowed
    ).toBe(false);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kepala-kcp",
        actorRole: "KEPALA_KCP",
        requestedById: "u-staf-kcp",
        currentStatus: "MENUNGGU_PERSETUJUAN_TAHAP_1",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KCP",
      })
    ).toEqual({ allowed: true, nextStatus: "MENUNGGU_PERSETUJUAN_TAHAP_2", stage: 1 });

    // Stage 2: only KASIE_UMUM (cabang induk)
    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kepala-cabang",
        actorRole: "KEPALA_CABANG",
        requestedById: "u-staf-kcp",
        stage1ReviewedById: "u-kepala-kcp",
        currentStatus: "MENUNGGU_PERSETUJUAN_TAHAP_2",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KCP",
      }).allowed
    ).toBe(false);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kasie-umum",
        actorRole: "KASIE_UMUM",
        requestedById: "u-staf-kcp",
        stage1ReviewedById: "u-kepala-kcp",
        currentStatus: "MENUNGGU_PERSETUJUAN_TAHAP_2",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KCP",
      })
    ).toEqual({ allowed: true, nextStatus: "DISETUJUI", stage: 2 });

    // Execute by ADMIN_CABANG
    expect(
      validateWorkflowTransition({
        action: "EXECUTE",
        actorId: "u-admin-cabang",
        actorRole: "ADMIN_CABANG",
        requestedById: "u-staf-kcp",
        stage1ReviewedById: "u-kepala-kcp",
        reviewedById: "u-kasie-umum",
        currentStatus: "DISETUJUI",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KCP",
      })
    ).toEqual({ allowed: true, nextStatus: "DIEKSEKUSI" });
  });

  test("enforces Kasie approval for branch/HQ PERBAIKAN/PEMELIHARAAN and Kepala approval for MUTASI/PENGHAPUSAN", () => {
    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kasie-umum",
        actorRole: "KASIE_UMUM",
        requestedById: "u-admin-cabang",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "PERBAIKAN",
        assetUnitType: "KANTOR_CABANG",
      }).allowed
    ).toBe(true);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kasie-ops",
        actorRole: "KASIE_OPERASIONAL",
        requestedById: "u-admin-cabang",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "PEMELIHARAAN",
        assetUnitType: "KANTOR_CABANG",
      }).allowed
    ).toBe(true);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kepala-cabang",
        actorRole: "KEPALA_CABANG",
        requestedById: "u-admin-cabang",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "PERBAIKAN",
        assetUnitType: "KANTOR_CABANG",
      }).allowed
    ).toBe(false);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kasie-ops-hq",
        actorRole: "KASIE_OPERASIONAL",
        requestedById: "u-admin-hq",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "PERBAIKAN",
        assetUnitType: "DIVISI",
      }).allowed
    ).toBe(true);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kabag",
        actorRole: "KEPALA_BAGIAN",
        requestedById: "u-admin-hq",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "PERBAIKAN",
        assetUnitType: "DIVISI",
      }).allowed
    ).toBe(false);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kepala-cabang",
        actorRole: "KEPALA_CABANG",
        requestedById: "u-admin-cabang",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "MUTASI",
        assetUnitType: "KANTOR_CABANG",
      }).allowed
    ).toBe(true);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-kasie-umum",
        actorRole: "KASIE_UMUM",
        requestedById: "u-admin-cabang",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "PENGHAPUSAN",
        assetUnitType: "KCP",
      }).allowed
    ).toBe(false);

    expect(
      validateWorkflowTransition({
        action: "APPROVE",
        actorId: "u-admin-cabang",
        actorRole: "ADMIN_CABANG",
        requestedById: "u-staf-kcp",
        currentStatus: "MENUNGGU_PERSETUJUAN",
        requestType: "MUTASI",
        assetUnitType: "KCP",
      }).allowed
    ).toBe(false);
  });
});
