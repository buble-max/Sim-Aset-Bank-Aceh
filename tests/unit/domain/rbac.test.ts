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

  test("enforces V2 10-role permissions matrix for branch and KCP roles", () => {
    expect(canPerform("ADMIN_CABANG", "ASSET_CREATE")).toBe(true);
    expect(canPerform("ADMIN_CABANG", "ASSET_VIEW_ALL")).toBe(false);
    expect(canPerform("ADMIN_CABANG", "REQUEST_REVIEW")).toBe(false);
    expect(canPerform("ADMIN_CABANG", "REQUEST_EXECUTE")).toBe(true);
    expect(canPerform("ADMIN_CABANG", "AUDIT_VIEW")).toBe(true);
    expect(canPerform("ADMIN_CABANG", "REPORT_EXPORT")).toBe(true);
    expect(canPerform("ADMIN_CABANG", "MASTER_MANAGE")).toBe(false);

    expect(canPerform("KEPALA_CABANG", "REQUEST_REVIEW")).toBe(true);
    expect(canPerform("KEPALA_CABANG", "REQUEST_EXECUTE")).toBe(false);
    expect(canPerform("KEPALA_CABANG", "AUDIT_VIEW")).toBe(true);
    expect(canPerform("KEPALA_CABANG", "REPORT_EXPORT")).toBe(true);

    expect(canPerform("KASIE_UMUM", "REQUEST_REVIEW")).toBe(true);
    expect(canPerform("KASIE_UMUM", "REQUEST_EXECUTE")).toBe(false);
    expect(canPerform("KASIE_OPERASIONAL", "REQUEST_REVIEW")).toBe(true);
    expect(canPerform("KASIE_OPERASIONAL", "AUDIT_VIEW")).toBe(false);

    expect(canPerform("KEPALA_KCP", "REQUEST_REVIEW")).toBe(true);
    expect(canPerform("KEPALA_KCP", "REPORT_EXPORT")).toBe(false);
    expect(canPerform("KEPALA_KCP", "AUDIT_VIEW")).toBe(false);

    expect(canPerform("STAF_KCP", "REQUEST_SUBMIT")).toBe(true);
    expect(canPerform("STAF_KCP", "DAMAGE_REPORT")).toBe(true);
    expect(canPerform("STAF_KCP", "REQUEST_REVIEW")).toBe(false);
    expect(canPerform("STAF_KCP", "REPORT_EXPORT")).toBe(false);
    expect(canPerform("STAF_KCP", "AUDIT_VIEW")).toBe(false);
  });

  test("enforces ADMIN_CABANG user governance and MENUNGGU_AKTIVASI + activator !== creator rules", () => {
    // ADMIN_CABANG creates KEPALA_CABANG & KEPALA_KCP -> MENUNGGU_AKTIVASI; STAF_KCP -> AKTIF
    const createKc = validateAdminUserMutation({
      actorId: "ac-1",
      actorRole: "ADMIN_CABANG",
      operation: "CREATE",
      targetRole: "KEPALA_CABANG",
      targetUnitInActorBranch: true,
    });
    expect(createKc).toEqual({ allowed: true, initialAccountStatus: "MENUNGGU_AKTIVASI" });

    const createKkcp = validateAdminUserMutation({
      actorId: "ac-1",
      actorRole: "ADMIN_CABANG",
      operation: "CREATE",
      targetRole: "KEPALA_KCP",
      targetUnitInActorBranch: true,
    });
    expect(createKkcp).toEqual({ allowed: true, initialAccountStatus: "MENUNGGU_AKTIVASI" });

    const createStafKcp = validateAdminUserMutation({
      actorId: "ac-1",
      actorRole: "ADMIN_CABANG",
      operation: "CREATE",
      targetRole: "STAF_KCP",
      targetUnitInActorBranch: true,
    });
    expect(createStafKcp).toEqual({ allowed: true, initialAccountStatus: "AKTIF" });

    // ADMIN_CABANG blocked from creating other roles or out-of-branch users
    for (const forbidden of [
      "ADMIN_CABANG",
      "ADMIN_ASET",
      "AUDITOR",
      "KEPALA_BAGIAN",
      "KASIE_UMUM",
      "KASIE_OPERASIONAL",
      "STAF_UNIT",
    ] as const) {
      expect(
        validateAdminUserMutation({
          actorId: "ac-1",
          actorRole: "ADMIN_CABANG",
          operation: "CREATE",
          targetRole: forbidden,
          targetUnitInActorBranch: true,
        }).allowed
      ).toBe(false);
    }

    expect(
      validateAdminUserMutation({
        actorId: "ac-1",
        actorRole: "ADMIN_CABANG",
        operation: "CREATE",
        targetRole: "STAF_KCP",
        targetUnitInActorBranch: false,
      }).allowed
    ).toBe(false);

    // ADMIN_CABANG cannot activate KEPALA_CABANG/KEPALA_KCP or modify own role
    expect(
      validateAdminUserMutation({
        actorId: "ac-1",
        actorRole: "ADMIN_CABANG",
        operation: "ACTIVATE",
        targetUserId: "kc-new",
        existingTargetRole: "KEPALA_CABANG",
        targetAccountStatus: "MENUNGGU_AKTIVASI",
        targetCreatedById: "ac-1",
        targetUnitInActorBranch: true,
      }).allowed
    ).toBe(false);

    // ADMIN_CABANG CAN deactivate incumbent KEPALA_CABANG in own branch
    expect(
      validateAdminUserMutation({
        actorId: "ac-1",
        actorRole: "ADMIN_CABANG",
        operation: "DEACTIVATE",
        targetUserId: "kc-old",
        existingTargetRole: "KEPALA_CABANG",
        targetUnitInActorBranch: true,
      }).allowed
    ).toBe(true);

    // ADMIN_ASET CAN create ADMIN_CABANG and activate pending KEPALA_CABANG/KEPALA_KCP if activator !== creator
    expect(
      validateAdminUserMutation({
        actorId: "admin-pusat",
        actorRole: "ADMIN_ASET",
        operation: "CREATE",
        targetRole: "ADMIN_CABANG",
      })
    ).toEqual({ allowed: true, initialAccountStatus: "AKTIF" });

    expect(
      validateAdminUserMutation({
        actorId: "admin-pusat",
        actorRole: "ADMIN_ASET",
        operation: "ACTIVATE",
        targetUserId: "kc-new",
        existingTargetRole: "KEPALA_CABANG",
        targetAccountStatus: "MENUNGGU_AKTIVASI",
        targetCreatedById: "ac-1",
      }).allowed
    ).toBe(true);

    // Activator === creator must ALWAYS be rejected
    expect(
      validateAdminUserMutation({
        actorId: "admin-pusat",
        actorRole: "ADMIN_ASET",
        operation: "ACTIVATE",
        targetUserId: "kc-new",
        existingTargetRole: "KEPALA_CABANG",
        targetAccountStatus: "MENUNGGU_AKTIVASI",
        targetCreatedById: "admin-pusat",
      }).allowed
    ).toBe(false);
  });
});
