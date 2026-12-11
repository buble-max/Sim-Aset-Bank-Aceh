import type { DomainUserRole } from "./rbac";
import type { DomainRequestType } from "./asset-code";

export type DomainRequestStatus =
  | "MENUNGGU_PERSETUJUAN"
  | "DISETUJUI"
  | "DITOLAK"
  | "DIEKSEKUSI"
  | "DIBATALKAN";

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
  reviewedById?: string | null;
  currentStatus?: DomainRequestStatus;
  requestType?: DomainRequestType;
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
  | { allowed: true; nextStatus: DomainRequestStatus }
  | { allowed: false; reason: string };

export function validateWorkflowTransition(input: TransitionInput): TransitionDecision {
  const { action, actorId, actorRole, requestedById, currentStatus } = input;

  if (action === "SUBMIT") {
    if (actorRole !== "STAF_UNIT" && actorRole !== "ADMIN_ASET") {
      return {
        allowed: false,
        reason: "Hanya Staf Unit atau Admin Aset yang dapat membuat pengajuan.",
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
    return { allowed: true, nextStatus: "MENUNGGU_PERSETUJUAN" };
  }

  if (currentStatus && TERMINAL_REQUEST_STATUSES.has(currentStatus)) {
    return {
      allowed: false,
      reason: `Status final (${currentStatus}) bersifat permanen dan tidak dapat diubah lagi.`,
    };
  }

  if (action === "APPROVE" || action === "REJECT") {
    if (actorRole !== "KEPALA_BAGIAN") {
      return {
        allowed: false,
        reason: "Hanya Kepala Bagian yang berwenang menyetujui atau menolak pengajuan.",
      };
    }
    if (currentStatus !== "MENUNGGU_PERSETUJUAN") {
      return {
        allowed: false,
        reason: `Pengajuan berstatus ${currentStatus ?? "tidak diketahui"} tidak dapat ditinjau.`,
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
    return {
      allowed: true,
      nextStatus: action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
    };
  }

  if (action === "EXECUTE") {
    if (actorRole !== "ADMIN_ASET") {
      return {
        allowed: false,
        reason: "Hanya Admin Aset yang berwenang mengeksekusi pengajuan yang telah disetujui.",
      };
    }
    if (currentStatus !== "DISETUJUI") {
      return {
        allowed: false,
        reason: "Pengajuan hanya dapat dieksekusi setelah disetujui oleh Kepala Bagian.",
      };
    }
    if (input.reviewedById && actorId === input.reviewedById) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: eksekutor tidak boleh sama dengan peninjau yang menyetujui.",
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
    if (currentStatus !== "MENUNGGU_PERSETUJUAN") {
      return {
        allowed: false,
        reason: "Pengajuan hanya dapat dibatalkan saat masih menunggu persetujuan.",
      };
    }
    return { allowed: true, nextStatus: "DIBATALKAN" };
  }

  return { allowed: false, reason: "Aksi alur persetujuan tidak dikenal." };
}
