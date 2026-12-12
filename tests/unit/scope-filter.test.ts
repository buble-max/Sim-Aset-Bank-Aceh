import { describe, expect, test } from "bun:test";
import { buildScopeFilter, isUnitInScope, type ResolvedUserScope } from "@/application/scope/branch-scope";

describe("Centralized buildScopeFilter (Branch & Audit Isolation)", () => {
  const globalScope: ResolvedUserScope = {
    isGlobal: true,
    role: "ADMIN_ASET",
    userId: "u-admin",
    unitId: "u-kp-umum",
    unitType: "DIVISI",
    branchId: "u-kp",
    accessibleUnitIds: null,
  };

  const branchAdminScope: ResolvedUserScope = {
    isGlobal: false,
    role: "ADMIN_CABANG",
    userId: "u-ac-bna",
    unitId: "kc-bna",
    unitType: "KANTOR_CABANG",
    branchId: "kc-bna",
    accessibleUnitIds: ["kc-bna", "kcp-lmn"],
  };

  const kcpStaffScope: ResolvedUserScope = {
    isGlobal: false,
    role: "STAF_KCP",
    userId: "u-staf-kcp",
    unitId: "kcp-lmn",
    unitType: "KCP",
    branchId: "kc-bna",
    accessibleUnitIds: ["kcp-lmn"],
  };

  test("returns unfiltered queries for global HQ roles including legacy NULL audit logs", () => {
    const filter = buildScopeFilter(globalScope);
    expect(filter.assets).toEqual({});
    expect(filter.users).toEqual({});
    expect(filter.assetRequests).toEqual({});
    expect(filter.damageReports).toEqual({});
    expect(filter.maintenanceRecords).toEqual({});
    expect(filter.auditLogs).toEqual({});
    expect(isUnitInScope(globalScope, "kc-lsm")).toBe(true);
  });

  test("restricts ADMIN_CABANG to own branch + child KCPs and strictly isolates audit_logs to branchId (excluding NULL)", () => {
    const filter = buildScopeFilter(branchAdminScope);
    expect(filter.units).toEqual({ id: { in: ["kc-bna", "kcp-lmn"] } });
    expect(filter.locations).toEqual({ unitId: { in: ["kc-bna", "kcp-lmn"] } });
    expect(filter.assets).toEqual({ unitId: { in: ["kc-bna", "kcp-lmn"] } });
    expect(filter.users).toEqual({ unitId: { in: ["kc-bna", "kcp-lmn"] } });
    expect(filter.assetRequests).toEqual({ asset: { unitId: { in: ["kc-bna", "kcp-lmn"] } } });
    expect(filter.damageReports).toEqual({ asset: { unitId: { in: ["kc-bna", "kcp-lmn"] } } });
    expect(filter.maintenanceRecords).toEqual({ asset: { unitId: { in: ["kc-bna", "kcp-lmn"] } } });
    // Strict equality on scopeBranchId excludes NULL legacy logs and other branches
    expect(filter.auditLogs).toEqual({ scopeBranchId: "kc-bna" });

    expect(isUnitInScope(branchAdminScope, "kc-bna")).toBe(true);
    expect(isUnitInScope(branchAdminScope, "kcp-lmn")).toBe(true);
    expect(isUnitInScope(branchAdminScope, "kc-lsm")).toBe(false);
    expect(isUnitInScope(branchAdminScope, "kcp-kru")).toBe(false);
  });

  test("restricts STAF_KCP to single KCP unit and denies auditLogs filter by default", () => {
    const filter = buildScopeFilter(kcpStaffScope);
    expect(filter.assets).toEqual({ unitId: { in: ["kcp-lmn"] } });
    expect(filter.auditLogs).toEqual({ id: "__FORBIDDEN_SCOPE__" });
    expect(isUnitInScope(kcpStaffScope, "kcp-lmn")).toBe(true);
    expect(isUnitInScope(kcpStaffScope, "kc-bna")).toBe(false);
  });
});
