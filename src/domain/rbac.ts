export type DomainUserRole =
  | "ADMIN_ASET"
  | "STAF_UNIT"
  | "KEPALA_BAGIAN"
  | "AUDITOR"
  | "ADMIN_CABANG"
  | "KASIE_UMUM"
  | "KASIE_OPERASIONAL"
  | "KEPALA_CABANG"
  | "KEPALA_KCP"
  | "STAF_KCP";

export type DomainAccountStatus = "AKTIF" | "MENUNGGU_AKTIVASI" | "NONAKTIF";

export type Permission =
  | "DASHBOARD_VIEW_ALL"
  | "DASHBOARD_VIEW_OWN_UNIT"
  | "LOOKUP_READ"
  | "MASTER_MANAGE"
  | "USER_LIST_VIEW"
  | "USER_MANAGE_STAF"
  | "USER_MANAGE_ADMIN_CABANG"
  | "USER_MANAGE_BRANCH"
  | "USER_ACTIVATE_PENDING"
  | "ASSET_VIEW_ALL"
  | "ASSET_VIEW_OWN_UNIT"
  | "ASSET_CREATE"
  | "ASSET_EDIT_NON_MUTATION"
  | "ASSET_PHOTO_MANAGE"
  | "DAMAGE_REPORT"
  | "DAMAGE_VERIFY"
  | "REQUEST_SUBMIT"
  | "REQUEST_REVIEW"
  | "REQUEST_EXECUTE"
  | "MAINTENANCE_SCHEDULE_MANAGE"
  | "MAINTENANCE_VIEW"
  | "REPORT_VIEW"
  | "REPORT_EXPORT"
  | "AUDIT_VIEW";

const ROLE_PERMISSIONS: Record<DomainUserRole, ReadonlySet<Permission>> = {
  ADMIN_ASET: new Set<Permission>([
    "DASHBOARD_VIEW_ALL",
    "LOOKUP_READ",
    "MASTER_MANAGE",
    "USER_LIST_VIEW",
    "USER_MANAGE_STAF",
    "USER_MANAGE_ADMIN_CABANG",
    "USER_ACTIVATE_PENDING",
    "ASSET_VIEW_ALL",
    "ASSET_CREATE",
    "ASSET_EDIT_NON_MUTATION",
    "ASSET_PHOTO_MANAGE",
    "DAMAGE_REPORT",
    "DAMAGE_VERIFY",
    "REQUEST_SUBMIT",
    "REQUEST_EXECUTE",
    "MAINTENANCE_SCHEDULE_MANAGE",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
    "AUDIT_VIEW",
  ]),
  STAF_UNIT: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "ASSET_VIEW_OWN_UNIT",
    "DAMAGE_REPORT",
    "REQUEST_SUBMIT",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
  ]),
  KEPALA_BAGIAN: new Set<Permission>([
    "DASHBOARD_VIEW_ALL",
    "LOOKUP_READ",
    "ASSET_VIEW_ALL",
    "REQUEST_REVIEW",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
    "AUDIT_VIEW",
  ]),
  AUDITOR: new Set<Permission>([
    "DASHBOARD_VIEW_ALL",
    "LOOKUP_READ",
    "ASSET_VIEW_ALL",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
    "AUDIT_VIEW",
  ]),
  ADMIN_CABANG: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "USER_LIST_VIEW",
    "USER_MANAGE_BRANCH",
    "ASSET_VIEW_OWN_UNIT",
    "ASSET_CREATE",
    "ASSET_EDIT_NON_MUTATION",
    "ASSET_PHOTO_MANAGE",
    "DAMAGE_REPORT",
    "DAMAGE_VERIFY",
    "REQUEST_SUBMIT",
    "REQUEST_EXECUTE",
    "MAINTENANCE_SCHEDULE_MANAGE",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
    "AUDIT_VIEW",
  ]),
  KEPALA_CABANG: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "ASSET_VIEW_OWN_UNIT",
    "REQUEST_REVIEW",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
    "AUDIT_VIEW",
  ]),
  KASIE_UMUM: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "ASSET_VIEW_OWN_UNIT",
    "DAMAGE_VERIFY",
    "REQUEST_REVIEW",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
  ]),
  KASIE_OPERASIONAL: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "ASSET_VIEW_OWN_UNIT",
    "DAMAGE_VERIFY",
    "REQUEST_REVIEW",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
    "REPORT_EXPORT",
  ]),
  KEPALA_KCP: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "ASSET_VIEW_OWN_UNIT",
    "REQUEST_REVIEW",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
  ]),
  STAF_KCP: new Set<Permission>([
    "DASHBOARD_VIEW_OWN_UNIT",
    "LOOKUP_READ",
    "ASSET_VIEW_OWN_UNIT",
    "DAMAGE_REPORT",
    "REQUEST_SUBMIT",
    "MAINTENANCE_VIEW",
    "REPORT_VIEW",
  ]),
};

export function canPerform(role: DomainUserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function isGlobalRole(role: DomainUserRole): boolean {
  return role === "ADMIN_ASET" || role === "KEPALA_BAGIAN" || role === "AUDITOR";
}

export interface AdminUserMutationInput {
  actorId: string;
  actorRole: DomainUserRole;
  operation: "CREATE" | "UPDATE" | "DEACTIVATE" | "ACTIVATE";
  targetUserId?: string;
  existingTargetRole?: DomainUserRole;
  targetRole?: DomainUserRole;
  targetAccountStatus?: DomainAccountStatus;
  targetCreatedById?: string | null;
  targetUnitInActorBranch?: boolean;
}

export type AdminUserMutationDecision =
  | { allowed: true; initialAccountStatus?: DomainAccountStatus }
  | { allowed: false; reason: string };

const BRANCH_PENDING_APPROVAL_ROLES: ReadonlySet<DomainUserRole> = new Set([
  "KEPALA_CABANG",
  "KEPALA_KCP",
]);

const BRANCH_MANAGED_ROLES: ReadonlySet<DomainUserRole> = new Set([
  "KEPALA_CABANG",
  "KEPALA_KCP",
  "STAF_KCP",
]);

/**
 * Enforces strict Segregation of Duties on user management via UI/API:
 * - Never allows self role modification, self deactivation, or self activation.
 * - ADMIN_ASET (Pusat):
 *   - May create/update/deactivate/activate STAF_UNIT and ADMIN_CABANG.
 *   - May activate KEPALA_CABANG/KEPALA_KCP in MENUNGGU_AKTIVASI (strictly when activator !== creator).
 *   - Cannot create/promote/modify KEPALA_BAGIAN, AUDITOR, ADMIN_ASET, or KASIE_*.
 * - ADMIN_CABANG (Cabang):
 *   - Strictly limited to own branch + child KCPs.
 *   - May create KEPALA_CABANG & KEPALA_KCP (always starts MENUNGGU_AKTIVASI) and STAF_KCP (AKTIF).
 *   - May deactivate KEPALA_CABANG, KEPALA_KCP, STAF_KCP in own branch, and update/activate STAF_KCP.
 *   - Cannot activate KEPALA_CABANG/KEPALA_KCP (prevents self-activation of fake approvers).
 *   - Cannot create/modify/deactivate ADMIN_CABANG, ADMIN_ASET, AUDITOR, KEPALA_BAGIAN, KASIE_*, or STAF_UNIT.
 */
export function validateAdminUserMutation(
  input: AdminUserMutationInput
): AdminUserMutationDecision {
  if (input.actorRole !== "ADMIN_ASET" && input.actorRole !== "ADMIN_CABANG") {
    return {
      allowed: false,
      reason: "Hanya Admin Aset Pusat atau Admin Cabang yang dapat mengelola akun pengguna.",
    };
  }

  if (input.targetUserId && input.targetUserId === input.actorId) {
    return {
      allowed: false,
      reason: "Admin tidak diperbolehkan mengubah peran, mengaktifkan, atau menonaktifkan akunnya sendiri.",
    };
  }

  if (input.actorRole === "ADMIN_ASET") {
    if (input.operation === "CREATE") {
      if (input.targetRole === "STAF_UNIT") {
        return { allowed: true };
      }
      if (input.targetRole === "ADMIN_CABANG") {
        return { allowed: true, initialAccountStatus: "AKTIF" };
      }
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: Admin Pusat hanya boleh membuat akun STAF_UNIT atau ADMIN_CABANG lewat antarmuka web. Peran penyetuju/auditor/pusat lainnya wajib lewat CLI pengelola sistem.",
      };
    }

    if (input.operation === "ACTIVATE") {
      // Allow activating pending KEPALA_CABANG / KEPALA_KCP created by another user (ADMIN_CABANG)
      if (
        input.existingTargetRole &&
        BRANCH_PENDING_APPROVAL_ROLES.has(input.existingTargetRole) &&
        input.targetAccountStatus === "MENUNGGU_AKTIVASI"
      ) {
        if (input.targetCreatedById && input.targetCreatedById === input.actorId) {
          return {
            allowed: false,
            reason:
              "Pelanggaran Segregation of Duties: aktivator akun tidak boleh sama dengan pembuat akun.",
          };
        }
        return { allowed: true };
      }

      if (
        input.existingTargetRole !== "STAF_UNIT" &&
        input.existingTargetRole !== "ADMIN_CABANG"
      ) {
        return {
          allowed: false,
          reason:
            "Pelanggaran Segregation of Duties: Admin Pusat tidak boleh mengaktifkan akun KEPALA_BAGIAN, AUDITOR, ADMIN_ASET, atau akun penyetuju yang bukan berstatus MENUNGGU_AKTIVASI.",
        };
      }
      return { allowed: true };
    }

    // UPDATE or DEACTIVATE by ADMIN_ASET
    if (
      input.existingTargetRole !== "STAF_UNIT" &&
      input.existingTargetRole !== "ADMIN_CABANG"
    ) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: Admin Pusat tidak boleh mengubah atau menonaktifkan akun KEPALA_BAGIAN, AUDITOR, ADMIN_ASET, atau peran penyetuju lainnya.",
      };
    }

    if (input.targetRole && input.targetRole !== input.existingTargetRole) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: Admin Pusat dilarang mengubah peran akun ke peran lain lewat antarmuka web.",
      };
    }

    return { allowed: true };
  }

  // actorRole === "ADMIN_CABANG"
  if (input.targetUnitInActorBranch === false) {
    return {
      allowed: false,
      reason: "Admin Cabang hanya dapat mengelola akun pada cabang dan KCP di bawah naungannya.",
    };
  }

  if (input.operation === "CREATE") {
    if (!input.targetRole || !BRANCH_MANAGED_ROLES.has(input.targetRole)) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: Admin Cabang hanya boleh membuat akun KEPALA_CABANG, KEPALA_KCP, dan STAF_KCP di bawah cabangnya.",
      };
    }
    const initialAccountStatus: DomainAccountStatus = BRANCH_PENDING_APPROVAL_ROLES.has(
      input.targetRole
    )
      ? "MENUNGGU_AKTIVASI"
      : "AKTIF";
    return { allowed: true, initialAccountStatus };
  }

  if (!input.existingTargetRole || !BRANCH_MANAGED_ROLES.has(input.existingTargetRole)) {
    return {
      allowed: false,
      reason:
        "Pelanggaran Segregation of Duties: Admin Cabang tidak boleh memodifikasi akun ADMIN_CABANG, ADMIN_ASET, AUDITOR, KEPALA_BAGIAN, KASIE, atau STAF_UNIT.",
    };
  }

  if (input.operation === "ACTIVATE") {
    if (BRANCH_PENDING_APPROVAL_ROLES.has(input.existingTargetRole)) {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: aktivasi akun KEPALA_CABANG dan KEPALA_KCP hanya boleh dilakukan oleh Admin Pusat atau CLI pengelola sistem.",
      };
    }
    return { allowed: true };
  }

  if (input.operation === "DEACTIVATE") {
    return { allowed: true };
  }

  // UPDATE by ADMIN_CABANG
  if (input.targetRole && input.targetRole !== input.existingTargetRole) {
    return {
      allowed: false,
      reason: "Pelanggaran Segregation of Duties: Admin Cabang dilarang mengubah peran akun.",
    };
  }

  if (BRANCH_PENDING_APPROVAL_ROLES.has(input.existingTargetRole)) {
    return {
      allowed: false,
      reason:
        "Untuk pergantian KEPALA_CABANG atau KEPALA_KCP, buat akun baru (MENUNGGU_AKTIVASI) atau nonaktifkan pejabat lama.",
    };
  }

  return { allowed: true };
}
