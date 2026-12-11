import { describe, expect, test } from "bun:test";
import { canPerform, validateAdminUserMutation } from "@/domain/rbac";

describe("RBAC permissions matrix", () => {
  test("enforces exact 4-role boundaries", () => {
    expect(canPerform("ADMIN_ASET", "ASSET_CREATE")).toBe(true);
    expect(canPerform("ADMIN_ASET", "REQUEST_REVIEW")).toBe(false);
    expect(canPerform("ADMIN_ASET", "REQUEST_EXECUTE")).toBe(true);
    expect(canPerform("ADMIN_ASET", "REPORT_EXPORT")).toBe(true);
    expect(canPerform("ADMIN_ASET", "MASTER_MANAGE")).toBe(true);

    expect(canPerform("STAF_UNIT", "ASSET_CREATE")).toBe(false);
    expect(canPerform("STAF_UNIT", "REQUEST_SUBMIT")).toBe(true);
    expect(canPerform("STAF_UNIT", "DAMAGE_REPORT")).toBe(true);
    expect(canPerform("STAF_UNIT", "REPORT_EXPORT")).toBe(false);
    expect(canPerform("STAF_UNIT", "AUDIT_VIEW")).toBe(false);

    expect(canPerform("KEPALA_BAGIAN", "REQUEST_REVIEW")).toBe(true);
    expect(canPerform("KEPALA_BAGIAN", "REQUEST_EXECUTE")).toBe(false);
    expect(canPerform("KEPALA_BAGIAN", "REPORT_EXPORT")).toBe(true);
    expect(canPerform("KEPALA_BAGIAN", "AUDIT_VIEW")).toBe(true);

    expect(canPerform("AUDITOR", "REPORT_VIEW")).toBe(true);
    expect(canPerform("AUDITOR", "REPORT_EXPORT")).toBe(true);
    expect(canPerform("AUDITOR", "AUDIT_VIEW")).toBe(true);
    expect(canPerform("AUDITOR", "ASSET_CREATE")).toBe(false);
    expect(canPerform("AUDITOR", "REQUEST_SUBMIT")).toBe(false);
    expect(canPerform("AUDITOR", "REQUEST_REVIEW")).toBe(false);
  });
});

describe("validateAdminUserMutation (User Management SoD)", () => {
  test("allows ADMIN_ASET to create and manage STAF_UNIT accounts only", () => {
    expect(
      validateAdminUserMutation({
        actorId: "admin-1",
        actorRole: "ADMIN_ASET",
        operation: "CREATE",
        targetRole: "STAF_UNIT",
      })
    ).toEqual({ allowed: true });

    expect(
      validateAdminUserMutation({
        actorId: "admin-1",
        actorRole: "ADMIN_ASET",
        operation: "UPDATE",
        targetUserId: "staf-1",
        existingTargetRole: "STAF_UNIT",
        targetRole: "STAF_UNIT",
      })
    ).toEqual({ allowed: true });

    expect(
      validateAdminUserMutation({
        actorId: "admin-1",
        actorRole: "ADMIN_ASET",
        operation: "DEACTIVATE",
        targetUserId: "staf-1",
        existingTargetRole: "STAF_UNIT",
      })
    ).toEqual({ allowed: true });
  });

  test("blocks ADMIN_ASET from creating, activating, or promoting KEPALA_BAGIAN or AUDITOR", () => {
    for (const forbiddenRole of ["KEPALA_BAGIAN", "AUDITOR", "ADMIN_ASET"] as const) {
      const createRes = validateAdminUserMutation({
        actorId: "admin-1",
        actorRole: "ADMIN_ASET",
        operation: "CREATE",
        targetRole: forbiddenRole,
      });
      expect(createRes.allowed).toBe(false);

      const promoteRes = validateAdminUserMutation({
        actorId: "admin-1",
        actorRole: "ADMIN_ASET",
        operation: "UPDATE",
        targetUserId: "staf-1",
        existingTargetRole: "STAF_UNIT",
        targetRole: forbiddenRole,
      });
      expect(promoteRes.allowed).toBe(false);
    }

    const activateKabag = validateAdminUserMutation({
      actorId: "admin-1",
      actorRole: "ADMIN_ASET",
      operation: "ACTIVATE",
      targetUserId: "kabag-1",
      existingTargetRole: "KEPALA_BAGIAN",
    });
    expect(activateKabag.allowed).toBe(false);
  });

  test("blocks ADMIN_ASET from changing own role or deactivating own account", () => {
    const selfRoleChange = validateAdminUserMutation({
      actorId: "admin-1",
      actorRole: "ADMIN_ASET",
      operation: "UPDATE",
      targetUserId: "admin-1",
      existingTargetRole: "ADMIN_ASET",
      targetRole: "KEPALA_BAGIAN",
    });
    expect(selfRoleChange.allowed).toBe(false);

    const selfDeactivate = validateAdminUserMutation({
      actorId: "admin-1",
      actorRole: "ADMIN_ASET",
      operation: "DEACTIVATE",
      targetUserId: "admin-1",
      existingTargetRole: "ADMIN_ASET",
    });
    expect(selfDeactivate.allowed).toBe(false);
  });
});
