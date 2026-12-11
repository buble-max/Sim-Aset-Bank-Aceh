import { describe, expect, test } from "bun:test";
import { escapeSpreadsheetCell } from "@/infrastructure/export/formula-escape";

describe("escapeSpreadsheetCell (Excel/CSV Formula Injection Protection)", () => {
  test("escapes strings starting with =, +, -, @, tab, or CR", () => {
    expect(escapeSpreadsheetCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeSpreadsheetCell("+SUM(A1:A10)")).toBe("'+SUM(A1:A10)");
    expect(escapeSpreadsheetCell("-2+3+cmd|' /C calc'!A0")).toBe("'-2+3+cmd|' /C calc'!A0");
    expect(escapeSpreadsheetCell("@SUM(1+1)*cmd")).toBe("'@SUM(1+1)*cmd");
    expect(escapeSpreadsheetCell("\t=1+1")).toBe("'\t=1+1");
    expect(escapeSpreadsheetCell("\r=1+1")).toBe("'\r=1+1");
    expect(escapeSpreadsheetCell("   =HYPERLINK(\"http://evil\")")).toBe(
      "'   =HYPERLINK(\"http://evil\")"
    );
  });

  test("preserves safe text and numeric values unmodified", () => {
    expect(escapeSpreadsheetCell("Laptop ThinkPad T14")).toBe("Laptop ThinkPad T14");
    expect(escapeSpreadsheetCell("BAS-ELK-2026-0001")).toBe("BAS-ELK-2026-0001");
    expect(escapeSpreadsheetCell(145000000)).toBe(145000000);
    expect(escapeSpreadsheetCell(0)).toBe(0);
    expect(escapeSpreadsheetCell(null)).toBe("");
    expect(escapeSpreadsheetCell(undefined)).toBe("");
  });
});
