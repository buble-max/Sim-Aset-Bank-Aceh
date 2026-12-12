import type { DomainUserRole } from "./rbac";
import type { DomainRequestType } from "./asset-code";
import { isBranchUnitType, isCentralUnitType, type DomainUnitType } from "./unit-hierarchy";

export type DomainRequestStatus =
  | "MENUNGGU_PERSETUJUAN"
  | "MENUNGGU_PERSETUJUAN_TAHAP_1"
  | "MENUNGGU_PERSETUJUAN_TAHAP_2"
  | "DISETUJUI"
  | "DITOLAK"
  | "DIEKSEKUSI"
  | "DIBATALKAN";

export type DomainApprovalFlow = "SINGLE_STAGE" | "TWO_STAGE_KCP";

export type WorkflowAction = "SUBMIT" | "APPROVE" | "REJECT" | "EXECUTE" | "CANCEL";

export interface MutationTargetInput {
  toUnitId?: string | null;
  toLocationId?: string | null;
  toHolder?: string | null;
}

export interface TransitionInput {
  action: WorkflowAction;
  actorId: string;
  actorRole: DomainUserRole;
  requestedById: string;
  stage1ReviewedById?: string | null;
  reviewedById?: string | null;
  currentStatus?: DomainRequestStatus;
  requestType?: DomainRequestType;
  assetUnitType?: DomainUnitType;
  approvalFlow?: DomainApprovalFlow;
  reason?: string;
  notes?: string;
  mutationTarget?: MutationTargetInput;
}

export const TERMINAL_REQUEST_STATUSES: ReadonlySet<DomainRequestStatus> = new Set([
  "DITOLAK",
  "DIEKSEKUSI",
  "DIBATALKAN",
]);

export type TransitionDecision =
  | {
      allowed: true;
      nextStatus: DomainRequestStatus;
      approvalFlow?: DomainApprovalFlow;
      stage?: 1 | 2;
    }
  | { allowed: false; reason: string };

const SUBMITTER_ROLES: ReadonlySet<DomainUserRole> = new Set([
  "STAF_UNIT",
  "STAF_KCP",
  "ADMIN_ASET",
  "ADMIN_CABANG",
]);

const MAINTENANCE_REQUEST_TYPES: ReadonlySet<DomainRequestType> = new Set([
  "PERBAIKAN",
  "PEMELIHARAAN",
]);

const KASIE_ROLES: ReadonlySet<DomainUserRole> = new Set(["KASIE_UMUM", "KASIE_OPERASIONAL"]);

export function determineApprovalFlow(input: {
  requesterRole: DomainUserRole;
  assetUnitType?: DomainUnitType;
  requestType?: DomainRequestType;
}): DomainApprovalFlow {
  if (
    input.requestType &&
    MAINTENANCE_REQUEST_TYPES.has(input.requestType) &&
    (input.requesterRole === "STAF_KCP" || input.assetUnitType === "KCP")
  ) {
    return "TWO_STAGE_KCP";
  }
  return "SINGLE_STAGE";
}

export function validateWorkflowTransition(input: TransitionInput): TransitionDecision {
  const { action, actorId, actorRole, requestedById, currentStatus } = input;

  if (action === "SUBMIT") {
    if (!SUBMITTER_ROLES.has(actorRole)) {
      return {
        allowed: false,
        reason: "Hanya Staf Unit, Staf KCP, Admin Aset, atau Admin Cabang yang dapat membuat pengajuan.",
      };
    }
    if (!input.reason || input.reason.trim().length < 5) {
      return {
        allowed: false,
        reason: "Alasan pengajuan wajib diisi minimal 5 karakter.",
      };
    }
    if (input.requestType === "MUTASI") {
      const target = input.mutationTarget;
      if (
        !target?.toUnitId?.trim() ||
        !target?.toLocationId?.trim() ||
        !target?.toHolder?.trim()
      ) {
        return {
          allowed: false,
          reason: "Pengajuan mutasi wajib menyertakan unit tujuan, lokasi tujuan, dan pemegang aset baru.",
        };
      }
    }

    const flow =
      input.approvalFlow ??
      determineApprovalFlow({
        requesterRole: actorRole,
        assetUnitType: input.assetUnitType,
        requestType: input.requestType,
      });

    if (flow === "TWO_STAGE_KCP") {
      return {
        allowed: true,
        nextStatus: "MENUNGGU_PERSETUJUAN_TAHAP_1",
        approvalFlow: "TWO_STAGE_KCP",
      };
    }
    return { allowed: true, nextStatus: "MENUNGGU_PERSETUJUAN" };
  }

  if (currentStatus && TERMINAL_REQUEST_STATUSES.has(currentStatus)) {
    return {
      allowed: false,
      reason: `Status final (${currentStatus}) bersifat permanen dan tidak dapat diubah lagi.`,
    };
  }

  if (action === "APPROVE" || action === "REJECT") {
    // Hard SoD: admin roles are NEVER approvers, and reviewer !== requester
    if (actorRole === "ADMIN_ASET" || actorRole === "ADMIN_CABANG") {
      return {
        allowed: false,
        reason: "Admin Aset maupun Admin Cabang tidak berwenang menyetujui atau menolak pengajuan.",
      };
    }
    if (actorId === requestedById) {
      return {
        allowed: false,
        reason: "Pelanggaran Segregation of Duties: peninjau tidak boleh sama dengan pengaju.",
      };
    }
    if (action === "REJECT" && (!input.notes || input.notes.trim().length < 3)) {
      return {
        allowed: false,
        reason: "Catatan alasan penolakan wajib diisi minimal 3 karakter.",
      };
    }

    // Two-stage KCP — Stage 1: KEPALA_KCP
    if (currentStatus === "MENUNGGU_PERSETUJUAN_TAHAP_1") {
      if (actorRole !== "KEPALA_KCP") {
        return {
          allowed: false,
          reason: "Persetujuan tahap 1 pengajuan KCP hanya dapat dilakukan oleh Kepala KCP.",
        };
      }
      return {
        allowed: true,
        nextStatus: action === "APPROVE" ? "MENUNGGU_PERSETUJUAN_TAHAP_2" : "DITOLAK",
        stage: 1,
      };
    }

    // Two-stage KCP — Stage 2: KASIE_UMUM cabang induk
    if (currentStatus === "MENUNGGU_PERSETUJUAN_TAHAP_2") {
      if (actorRole !== "KASIE_UMUM") {
        return {
          allowed: false,
          reason:
            "Persetujuan akhir (tahap 2) pengajuan KCP hanya dapat dilakukan oleh Kasie Umum cabang induk.",
        };
      }
      if (input.stage1ReviewedById && actorId === input.stage1ReviewedById) {
        return {
          allowed: false,
          reason:
            "Pelanggaran Segregation of Duties: penyetuju tahap 2 tidak boleh sama dengan penyetuju tahap 1.",
        };
      }
      return {
        allowed: true,
        nextStatus: action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
        stage: 2,
      };
    }

    // Single-stage approval
    if (currentStatus !== "MENUNGGU_PERSETUJUAN") {
      return {
        allowed: false,
        reason: `Pengajuan berstatus ${currentStatus ?? "tidak diketahui"} tidak dapat ditinjau.`,
      };
    }

    // V2 context-aware approver check when assetUnitType & requestType are known
    if (input.assetUnitType && input.requestType) {
      if (MAINTENANCE_REQUEST_TYPES.has(input.requestType)) {
        // Branch & HQ maintenance/repair: KASIE_UMUM or KASIE_OPERASIONAL (NOT Kepala)
        if (!KASIE_ROLES.has(actorRole)) {
          return {
            allowed: false,
            reason:
              "Pengajuan perbaikan dan pemeliharaan di Cabang maupun Kantor Pusat disetujui oleh Kasie Umum atau Kasie Operasional, bukan Kepala.",
          };
        }
        return {
          allowed: true,
          nextStatus: action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
        };
      }

      // MUTASI & PENGHAPUSAN: approved by Kepala (KEPALA_CABANG for branch/KCP, KEPALA_BAGIAN for HQ)
      if (isBranchUnitType(input.assetUnitType)) {
        if (actorRole !== "KEPALA_CABANG") {
          return {
            allowed: false,
            reason:
              "Pengajuan mutasi dan penghapusan aset cabang/KCP hanya dapat disetujui oleh Kepala Cabang.",
          };
        }
        return {
          allowed: true,
          nextStatus: action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
        };
      }

      if (isCentralUnitType(input.assetUnitType)) {
        if (actorRole !== "KEPALA_BAGIAN") {
          return {
            allowed: false,
            reason:
              "Pengajuan mutasi dan penghapusan aset Kantor Pusat hanya dapat disetujui oleh Kepala Bagian.",
          };
        }
        return {
          allowed: true,
          nextStatus: action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
        };
      }
    }

    // Legacy fallback when assetUnitType/requestType are omitted (backward-compatible with v1 unit tests)
    if (actorRole !== "KEPALA_BAGIAN") {
      return {
        allowed: false,
        reason: "Hanya Kepala Bagian yang berwenang menyetujui atau menolak pengajuan.",
      };
    }
    return {
      allowed: true,
      nextStatus: action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
    };
  }

  if (action === "EXECUTE") {
    if (currentStatus !== "DISETUJUI") {
      return {
        allowed: false,
        reason: "Pengajuan hanya dapat dieksekusi setelah berstatus DISETUJUI.",
      };
    }
    if (input.reviewedById && actorId === input.reviewedById) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: eksekutor tidak boleh sama dengan peninjau yang menyetujui.",
      };
    }
    if (input.stage1ReviewedById && actorId === input.stage1ReviewedById) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: eksekutor tidak boleh sama dengan peninjau tahap 1.",
      };
    }

    if (input.assetUnitType && isBranchUnitType(input.assetUnitType)) {
      if (actorRole !== "ADMIN_CABANG" && actorRole !== "ADMIN_ASET") {
        return {
          allowed: false,
          reason: "Pengajuan aset cabang/KCP hanya dapat dieksekusi oleh Admin Cabang.",
        };
      }
      return { allowed: true, nextStatus: "DIEKSEKUSI" };
    }

    if (actorRole !== "ADMIN_ASET") {
      return {
        allowed: false,
        reason: "Hanya Admin Aset yang berwenang mengeksekusi pengajuan Kantor Pusat.",
      };
    }
    return { allowed: true, nextStatus: "DIEKSEKUSI" };
  }

  if (action === "CANCEL") {
    if (actorId !== requestedById) {
      return {
        allowed: false,
        reason: "Hanya pengaju asli yang dapat membatalkan pengajuan ini.",
      };
    }
    if (
      currentStatus !== "MENUNGGU_PERSETUJUAN" &&
      currentStatus !== "MENUNGGU_PERSETUJUAN_TAHAP_1"
    ) {
      return {
        allowed: false,
        reason: "Pengajuan hanya dapat dibatalkan saat masih menunggu persetujuan awal.",
      };
    }
    return { allowed: true, nextStatus: "DIBATALKAN" };
  }

  return { allowed: false, reason: "Aksi alur persetujuan tidak dikenal." };
}
