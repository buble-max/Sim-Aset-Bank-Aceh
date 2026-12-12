import { NextResponse } from "next/server";
import type { Prisma, PrismaClient } from "@prisma/client";
import { canPerform, isGlobalRole, type DomainUserRole } from "@/domain/rbac";
import { isCentralUnitType, type DomainUnitType } from "@/domain/unit-hierarchy";

export const SCOPE_NOT_FOUND_MESSAGE =
  "Data tidak ditemukan atau di luar cakupan akses Anda.";

export const SCOPE_UNIT_FILTER_ERROR =
  "Unit tidak ditemukan atau di luar cakupan akses Anda.";

export function scopeNotFoundResponse(): NextResponse {
  return NextResponse.json({ error: SCOPE_NOT_FOUND_MESSAGE }, { status: 404 });
}

export interface ScopeSubject {
  id: string;
  role: DomainUserRole;
  unitId: string;
  unitType: DomainUnitType;
}

export interface ResolvedUserScope {
  isGlobal: boolean;
  role: DomainUserRole;
  userId: string;
  unitId: string;
  unitType: DomainUnitType;
  /** Root branch ID (KANTOR_CABANG for branch/KCP, KANTOR_PUSAT for HQ/Divisi). */
  branchId: string;
  /** null for global HQ roles; otherwise explicit list of accessible unit IDs. */
  accessibleUnitIds: string[] | null;
}

export interface EntityScopeFilters {
  units: Prisma.UnitWhereInput;
  locations: Prisma.LocationWhereInput;
  assets: Prisma.AssetWhereInput;
  users: Prisma.UserWhereInput;
  assetRequests: Prisma.AssetRequestWhereInput;
  damageReports: Prisma.DamageReportWhereInput;
  maintenanceRecords: Prisma.MaintenanceRecordWhereInput;
  auditLogs: Prisma.AuditLogWhereInput;
}

const BRANCH_WIDE_ROLES: ReadonlySet<DomainUserRole> = new Set([
  "ADMIN_CABANG",
  "KEPALA_CABANG",
  "KASIE_UMUM",
  "KASIE_OPERASIONAL",
]);

/**
 * Single centralized resolver for user unit/branch visibility.
 * - ADMIN_ASET, KEPALA_BAGIAN, AUDITOR -> global (all units across the bank, including legacy NULL audit logs).
 * - Branch-wide roles on KANTOR_CABANG -> own branch + all child KCPs.
 * - KASIE_UMUM / KASIE_OPERASIONAL on KANTOR_PUSAT or DIVISI -> KANTOR_PUSAT + all child DIVISIs.
 * - STAF_UNIT on KANTOR_CABANG or KANTOR_PUSAT -> own unit + direct children.
 * - KEPALA_KCP, STAF_KCP, STAF_UNIT on DIVISI -> own unit only.
 */
export async function resolveUserScope(
  prismaClient: PrismaClient,
  user: ScopeSubject
): Promise<ResolvedUserScope> {
  const unit = await prismaClient.unit.findUnique({
    where: { id: user.unitId },
    select: { id: true, type: true, parentUnitId: true },
  });

  const effectiveType = (unit?.type ?? user.unitType) as DomainUnitType;
  const branchId = unit?.parentUnitId ?? user.unitId;

  if (isGlobalRole(user.role)) {
    return {
      isGlobal: true,
      role: user.role,
      userId: user.id,
      unitId: user.unitId,
      unitType: effectiveType,
      branchId,
      accessibleUnitIds: null,
    };
  }

  // KCP-only roles (KEPALA_KCP, STAF_KCP) are strictly scoped to their single KCP unit
  if (user.role === "KEPALA_KCP" || user.role === "STAF_KCP") {
    return {
      isGlobal: false,
      role: user.role,
      userId: user.id,
      unitId: user.unitId,
      unitType: effectiveType,
      branchId,
      accessibleUnitIds: [user.unitId],
    };
  }

  // Branch-wide or HQ-wide Kasie roles
  if (BRANCH_WIDE_ROLES.has(user.role)) {
    if (isCentralUnitType(effectiveType)) {
      const hqRootId = effectiveType === "KANTOR_PUSAT" ? user.unitId : branchId;
      const children = await prismaClient.unit.findMany({
        where: { parentUnitId: hqRootId },
        select: { id: true },
      });
      return {
        isGlobal: false,
        role: user.role,
        userId: user.id,
        unitId: user.unitId,
        unitType: effectiveType,
        branchId: hqRootId,
        accessibleUnitIds: [hqRootId, ...children.map((c) => c.id)],
      };
    }

    // Branch role on KANTOR_CABANG -> branch + all child KCPs
    const kcps = await prismaClient.unit.findMany({
      where: { parentUnitId: branchId },
      select: { id: true },
    });
    return {
      isGlobal: false,
      role: user.role,
      userId: user.id,
      unitId: user.unitId,
      unitType: effectiveType,
      branchId,
      accessibleUnitIds: [branchId, ...kcps.map((k) => k.id)],
    };
  }

  // STAF_UNIT: own unit + direct children (e.g. KC + KCPs if assigned to KC; single DIVISI if assigned to DIVISI)
  const children = await prismaClient.unit.findMany({
    where: { parentUnitId: user.unitId },
    select: { id: true },
  });

  return {
    isGlobal: false,
    role: user.role,
    userId: user.id,
    unitId: user.unitId,
    unitType: effectiveType,
    branchId,
    accessibleUnitIds: [user.unitId, ...children.map((c) => c.id)],
  };
}

/**
 * Single centralized scope filter builder used by ALL queries/repositories.
 * Guarantees that:
 * - Global roles see all records (including legacy audit logs where scope_branch_id IS NULL).
 * - Branch roles see ONLY records within their branch + child KCPs.
 * - Branch audit logs strictly match `scopeBranchId = scope.branchId` (excluding NULL & other branches).
 */
export function buildScopeFilter(scope: ResolvedUserScope): EntityScopeFilters {
  if (scope.isGlobal || scope.accessibleUnitIds === null) {
    return {
      units: {},
      locations: {},
      assets: {},
      users: {},
      assetRequests: {},
      damageReports: {},
      maintenanceRecords: {},
      auditLogs: {},
    };
  }

  const unitIds = scope.accessibleUnitIds;
  const auditLogsFilter: Prisma.AuditLogWhereInput = canPerform(scope.role, "AUDIT_VIEW")
    ? { scopeBranchId: scope.branchId }
    : { id: "__FORBIDDEN_SCOPE__" };

  return {
    units: { id: { in: unitIds } },
    locations: { unitId: { in: unitIds } },
    assets: { unitId: { in: unitIds } },
    users: { unitId: { in: unitIds } },
    assetRequests: { asset: { unitId: { in: unitIds } } },
    damageReports: { asset: { unitId: { in: unitIds } } },
    maintenanceRecords: { asset: { unitId: { in: unitIds } } },
    auditLogs: auditLogsFilter,
  };
}

export async function resolveScopedUnitFilter(
  prismaClient: PrismaClient,
  scope: ResolvedUserScope,
  unitIdFilter: string | undefined | null
): Promise<
  | { ok: true; unitIds: string[] | undefined }
  | { ok: false; status: number; message: string }
> {
  const cleanFilter = unitIdFilter?.trim() || "";
  if (!cleanFilter) {
    return {
      ok: true,
      unitIds: scope.isGlobal ? undefined : (scope.accessibleUnitIds ?? []),
    };
  }

  const children = await prismaClient.unit.findMany({
    where: { parentUnitId: cleanFilter },
    select: { id: true },
  });
  const expanded = [cleanFilter, ...children.map((c) => c.id)];

  if (!scope.isGlobal && scope.accessibleUnitIds) {
    const intersection = expanded.filter((id) => scope.accessibleUnitIds!.includes(id));
    if (intersection.length === 0) {
      // Identical response for both "out-of-scope unit" and "non-existent unit"
      return { ok: false, status: 403, message: SCOPE_UNIT_FILTER_ERROR };
    }
    return { ok: true, unitIds: intersection };
  }

  return { ok: true, unitIds: expanded };
}

export function isUnitInScope(scope: ResolvedUserScope, unitId: string): boolean {
  if (scope.isGlobal || scope.accessibleUnitIds === null) {
    return true;
  }
  return scope.accessibleUnitIds.includes(unitId);
}

export async function getRequestScope(
  prismaClient: PrismaClient,
  user: ScopeSubject
): Promise<{ scope: ResolvedUserScope; filters: EntityScopeFilters }> {
  const scope = await resolveUserScope(prismaClient, user);
  const filters = buildScopeFilter(scope);
  return { scope, filters };
}

export function auditScopeFromUnit(unit: {
  id: string;
  parentUnitId: string | null;
}): { scopeUnitId: string; scopeBranchId: string } {
  return {
    scopeUnitId: unit.id,
    scopeBranchId: unit.parentUnitId ?? unit.id,
  };
}

/**
 * Resolves the canonical (scopeUnitId, scopeBranchId) pair for writing audit_logs.
 * - For KCP -> scopeUnitId = KCP.id, scopeBranchId = parent KANTOR_CABANG.id
 * - For DIVISI -> scopeUnitId = DIVISI.id, scopeBranchId = parent KANTOR_PUSAT.id
 * - For KANTOR_CABANG / KANTOR_PUSAT -> scopeUnitId = unit.id, scopeBranchId = unit.id
 */
export async function resolveAuditScope(
  prismaClient: Pick<PrismaClient, "unit">,
  unitId: string | null | undefined
): Promise<{ scopeUnitId: string | null; scopeBranchId: string | null }> {
  if (!unitId) {
    return { scopeUnitId: null, scopeBranchId: null };
  }
  const unit = await prismaClient.unit.findUnique({
    where: { id: unitId },
    select: { id: true, parentUnitId: true },
  });
  if (!unit) {
    return { scopeUnitId: null, scopeBranchId: null };
  }
  return {
    scopeUnitId: unit.id,
    scopeBranchId: unit.parentUnitId ?? unit.id,
  };
}
