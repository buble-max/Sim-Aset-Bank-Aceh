import { describe, expect, test } from "bun:test";
import {
  isBranchUnitType,
  isCentralUnitType,
  validateRoleUnitPlacement,
  validateUnitHierarchy,
} from "@/domain/unit-hierarchy";

describe("unit-hierarchy (KCP & 1-level parent rules)", () => {
  test("validates parent-child unit hierarchy rules including KCP -> KANTOR_CABANG", () => {
    expect(validateUnitHierarchy({ type: "KANTOR_PUSAT", parentUnitType: null })).toEqual({
      valid: true,
    });
    expect(validateUnitHierarchy({ type: "KANTOR_CABANG", parentUnitType: null })).toEqual({
      valid: true,
    });
    expect(validateUnitHierarchy({ type: "DIVISI", parentUnitType: "KANTOR_PUSAT" })).toEqual({
      valid: true,
    });
    expect(validateUnitHierarchy({ type: "KCP", parentUnitType: "KANTOR_CABANG" })).toEqual({
      valid: true,
    });

    // Reject invalid combinations
    expect(validateUnitHierarchy({ type: "KCP", parentUnitType: null }).valid).toBe(false);
    expect(validateUnitHierarchy({ type: "KCP", parentUnitType: "KANTOR_PUSAT" }).valid).toBe(false);
    expect(validateUnitHierarchy({ type: "KCP", parentUnitType: "KCP" }).valid).toBe(false);
    expect(validateUnitHierarchy({ type: "KCP", parentUnitType: "DIVISI" }).valid).toBe(false);
    expect(validateUnitHierarchy({ type: "DIVISI", parentUnitType: "KANTOR_CABANG" }).valid).toBe(false);
    expect(validateUnitHierarchy({ type: "KANTOR_CABANG", parentUnitType: "KANTOR_PUSAT" }).valid).toBe(false);
  });

  test("validates role placement on unit types", () => {
    expect(validateRoleUnitPlacement("ADMIN_CABANG", "KANTOR_CABANG").valid).toBe(true);
    expect(validateRoleUnitPlacement("ADMIN_CABANG", "KCP").valid).toBe(false);
    expect(validateRoleUnitPlacement("ADMIN_CABANG", "KANTOR_PUSAT").valid).toBe(false);

    expect(validateRoleUnitPlacement("KEPALA_CABANG", "KANTOR_CABANG").valid).toBe(true);
    expect(validateRoleUnitPlacement("KEPALA_CABANG", "KCP").valid).toBe(false);

    expect(validateRoleUnitPlacement("KEPALA_KCP", "KCP").valid).toBe(true);
    expect(validateRoleUnitPlacement("KEPALA_KCP", "KANTOR_CABANG").valid).toBe(false);

    expect(validateRoleUnitPlacement("STAF_KCP", "KCP").valid).toBe(true);
    expect(validateRoleUnitPlacement("STAF_KCP", "KANTOR_CABANG").valid).toBe(false);

    expect(validateRoleUnitPlacement("KASIE_UMUM", "KANTOR_CABANG").valid).toBe(true);
    expect(validateRoleUnitPlacement("KASIE_UMUM", "KANTOR_PUSAT").valid).toBe(true);
    expect(validateRoleUnitPlacement("KASIE_UMUM", "DIVISI").valid).toBe(true);
    expect(validateRoleUnitPlacement("KASIE_UMUM", "KCP").valid).toBe(false);

    expect(validateRoleUnitPlacement("KASIE_OPERASIONAL", "KANTOR_CABANG").valid).toBe(true);
    expect(validateRoleUnitPlacement("KASIE_OPERASIONAL", "KCP").valid).toBe(false);

    expect(validateRoleUnitPlacement("ADMIN_ASET", "DIVISI").valid).toBe(true);
    expect(validateRoleUnitPlacement("ADMIN_ASET", "KANTOR_CABANG").valid).toBe(false);
    expect(validateRoleUnitPlacement("STAF_UNIT", "KCP").valid).toBe(false);

    expect(isCentralUnitType("KANTOR_PUSAT")).toBe(true);
    expect(isCentralUnitType("DIVISI")).toBe(true);
    expect(isCentralUnitType("KANTOR_CABANG")).toBe(false);
    expect(isBranchUnitType("KANTOR_CABANG")).toBe(true);
    expect(isBranchUnitType("KCP")).toBe(true);
    expect(isBranchUnitType("DIVISI")).toBe(false);
  });
});
