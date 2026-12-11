const DANGEROUS_FORMULA_PREFIX = /^[\s\t\r\n]*[=+\-@]|^[\t\r]/;

/**
 * Prevents spreadsheet formula injection (CSV/Excel DDE & formula evaluation)
 * by prefixing any string starting with =, +, -, @, tab, or CR (even after leading spaces)
 * with a leading single quote ('). Real numeric values pass through as numbers.
 */
export function escapeSpreadsheetCell(value: unknown): string | number {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value);
  if (DANGEROUS_FORMULA_PREFIX.test(str)) {
    return `'${str}`;
  }
  return str;
}
