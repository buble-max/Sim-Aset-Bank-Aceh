export type PasswordPolicyResult =
  | { valid: true }
  | { valid: false; errors: string[] };

export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  const errors: string[] = [];

  if (typeof password !== "string" || password.length < 8) {
    errors.push("Password minimal 8 karakter.");
  }
  if (!/[A-Z]/.test(password)) {
    errors.push("Password harus mengandung minimal 1 huruf besar (A-Z).");
  }
  if (!/[a-z]/.test(password)) {
    errors.push("Password harus mengandung minimal 1 huruf kecil (a-z).");
  }
  if (!/[0-9]/.test(password)) {
    errors.push("Password harus mengandung minimal 1 angka (0-9).");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true };
}
