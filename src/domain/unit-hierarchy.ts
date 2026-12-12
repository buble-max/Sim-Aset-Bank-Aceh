import type { DomainUserRole } from "./rbac";

export type DomainUnitType = "KANTOR_PUSAT" | "KANTOR_CABANG" | "DIVISI" | "KCP";

export interface UnitHierarchyCheckInput {
  type: DomainUnitType;
  parentUnitType: DomainUnitType | null;
}

export type ValidationResult = { valid: true } | { valid: false; reason: string };

export function isCentralUnitType(type: DomainUnitType): boolean {
  return type === "KANTOR_PUSAT" || type === "DIVISI";
}

export function isBranchUnitType(type: DomainUnitType): boolean {
  return type === "KANTOR_CABANG" || type === "KCP";
}

/**
 * Enforces strict 1-level parent-child hierarchy:
 * - KANTOR_PUSAT: root only (no parent)
 * - KANTOR_CABANG: root only (no parent)
 * - DIVISI: must belong to KANTOR_PUSAT
 * - KCP: must belong to KANTOR_CABANG
 */
export function validateUnitHierarchy(input: UnitHierarchyCheckInput): ValidationResult {
  const { type, parentUnitType } = input;

  if (type === "KANTOR_PUSAT" || type === "KANTOR_CABANG") {
    if (parentUnitType !== null) {
      return {
        valid: false,
        reason: `Unit bertipe ${type} tidak boleh memiliki unit induk.`,
      };
    }
    return { valid: true };
  }

  if (type === "DIVISI") {
    if (parentUnitType !== "KANTOR_PUSAT") {
      return {
        valid: false,
        reason: "Unit bertipe DIVISI wajib memiliki induk bertipe KANTOR_PUSAT.",
      };
    }
    return { valid: true };
  }

  if (type === "KCP") {
    if (parentUnitType !== "KANTOR_CABANG") {
      return {
        valid: false,
        reason: "Unit bertipe KCP wajib memiliki induk bertipe KANTOR_CABANG.",
      };
    }
    return { valid: true };
  }

  return { valid: false, reason: "Tipe unit tidak dikenal." };
}

/**
 * Enforces valid placement of each user role on unit types.
 */
export function validateRoleUnitPlacement(
  role: DomainUserRole,
  unitType: DomainUnitType
): ValidationResult {
  switch (role) {
    case "ADMIN_ASET":
    case "KEPALA_BAGIAN":
    case "AUDITOR":
      if (!isCentralUnitType(unitType)) {
        return {
          valid: false,
          reason: `Peran ${role} wajib ditempatkan pada Kantor Pusat atau Divisi.`,
        };
      }
      return { valid: true };

    case "ADMIN_CABANG":
    case "KEPALA_CABANG":
      if (unitType !== "KANTOR_CABANG") {
        return {
          valid: false,
          reason: `Peran ${role} wajib ditempatkan pada unit bertipe KANTOR_CABANG.`,
        };
      }
      return { valid: true };

    case "KEPALA_KCP":
    case "STAF_KCP":
      if (unitType !== "KCP") {
        return {
          valid: false,
          reason: `Peran ${role} wajib ditempatkan pada unit bertipe KCP.`,
        };
      }
      return { valid: true };

    case "KASIE_UMUM":
    case "KASIE_OPERASIONAL":
      if (unitType === "KCP") {
        return {
          valid: false,
          reason: `Peran ${role} hanya boleh ditempatkan pada Kantor Cabang atau Kantor Pusat/Divisi.`,
        };
      }
      return { valid: true };

    case "STAF_UNIT":
      if (unitType === "KCP") {
        return {
          valid: false,
          reason: "Untuk unit KCP, gunakan peran STAF_KCP bukan STAF_UNIT.",
        };
      }
      return { valid: true };
  }
}
