export type DomainUserRole = "ADMIN_ASET" | "STAF_UNIT" | "KEPALA_BAGIAN" | "AUDITOR";

export type Permission =
  | "DASHBOARD_VIEW_ALL"
  | "DASHBOARD_VIEW_OWN_UNIT"
  | "LOOKUP_READ"
  | "MASTER_MANAGE"
  | "USER_LIST_VIEW"
  | "USER_MANAGE_STAF"
  | "ASSET_VIEW_ALL"
  | "ASSET_VIEW_OWN_UNIT"
  | "ASSET_CREATE"
  | "ASSET_EDIT_NON_MUTATION"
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
    "ASSET_VIEW_ALL",
    "ASSET_CREATE",
    "ASSET_EDIT_NON_MUTATION",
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
};

export function canPerform(role: DomainUserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export interface AdminUserMutationInput {
  actorId: string;
  actorRole: DomainUserRole;
  operation: "CREATE" | "UPDATE" | "DEACTIVATE" | "ACTIVATE";
  targetUserId?: string;
  existingTargetRole?: DomainUserRole;
  targetRole?: DomainUserRole;
}

export type AdminUserMutationDecision =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Enforces strict Segregation of Duties on user management via UI/API:
 * - Only ADMIN_ASET may access user management API.
 * - ADMIN_ASET may ONLY create, update, activate, or deactivate STAF_UNIT accounts.
 * - Privileged accounts (KEPALA_BAGIAN, AUDITOR, ADMIN_ASET) must be managed via system CLI/seed.
 * - ADMIN_ASET may never modify or deactivate their own account/role.
 */
export function validateAdminUserMutation(
  input: AdminUserMutationInput
): AdminUserMutationDecision {
  if (input.actorRole !== "ADMIN_ASET") {
    return {
      allowed: false,
      reason: "Hanya Admin Aset yang dapat mengakses manajemen akun Staf Unit.",
    };
  }

  if (input.targetUserId && input.targetUserId === input.actorId) {
    return {
      allowed: false,
      reason: "Admin Aset tidak diperbolehkan mengubah peran atau menonaktifkan akunnya sendiri.",
    };
  }

  if (input.operation === "CREATE") {
    if (input.targetRole !== "STAF_UNIT") {
      return {
        allowed: false,
        reason:
          "Pelanggaran Segregation of Duties: Admin Aset hanya boleh membuat akun STAF_UNIT. Akun KEPALA_BAGIAN/AUDITOR/ADMIN_ASET wajib dikelola lewat CLI pengelola sistem.",
      };
    }
    return { allowed: true };
  }

  if (input.existingTargetRole !== "STAF_UNIT") {
    return {
      allowed: false,
      reason:
        "Pelanggaran Segregation of Duties: Admin Aset tidak boleh mengubah, mengaktifkan, atau menonaktifkan akun KEPALA_BAGIAN, AUDITOR, maupun ADMIN_ASET.",
    };
  }

  if (input.targetRole && input.targetRole !== "STAF_UNIT") {
    return {
      allowed: false,
      reason:
        "Pelanggaran Segregation of Duties: Admin Aset dilarang menaikkan atau mengubah peran akun menjadi KEPALA_BAGIAN, AUDITOR, atau ADMIN_ASET.",
    };
  }

  return { allowed: true };
}
