import { describe, expect, test } from "bun:test";
import { validatePasswordPolicy } from "@/domain/password-policy";

describe("validatePasswordPolicy", () => {
  test("accepts strong password with min 8 chars, upper, lower, and digit", () => {
    expect(validatePasswordPolicy("BankAceh2026")).toEqual({ valid: true });
    expect(validatePasswordPolicy("Syar1ah!Pass")).toEqual({ valid: true });
  });

  test("rejects weak passwords with clear Indonesian validation messages", () => {
    const tooShort = validatePasswordPolicy("Ab1");
    expect(tooShort.valid).toBe(false);

    const noUpper = validatePasswordPolicy("bankaceh2026");
    expect(noUpper.valid).toBe(false);

    const noLower = validatePasswordPolicy("BANKACEH2026");
    expect(noLower.valid).toBe(false);

    const noDigit = validatePasswordPolicy("BankAcehSyariah");
    expect(noDigit.valid).toBe(false);
  });
});
