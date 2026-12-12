import { describe, expect, test } from "bun:test";
import { formatAssetCode, formatRequestNumber } from "@/domain/asset-code";

describe("asset-code", () => {
  test("formats automatic asset code BAS-<CAT>-<YEAR>-<SEQ4>", () => {
    expect(formatAssetCode("elk", 2026, 1)).toBe("BAS-ELK-2026-0001");
    expect(formatAssetCode("KND", 2024, 42)).toBe("BAS-KND-2024-0042");
    expect(formatAssetCode("GDG", 2021, 1005)).toBe("BAS-GDG-2021-1005");
  });

  test("rejects invalid category code or sequence <= 0", () => {
    expect(() => formatAssetCode("", 2026, 1)).toThrow();
    expect(() => formatAssetCode("ELK", 2026, 0)).toThrow();
  });

  test("formats request numbers for MUTASI, PERBAIKAN, PEMELIHARAAN, PENGHAPUSAN", () => {
    expect(formatRequestNumber("MUTASI", 2026, 1)).toBe("REQ-MUT-2026-0001");
    expect(formatRequestNumber("PERBAIKAN", 2026, 12)).toBe("REQ-PRB-2026-0012");
    expect(formatRequestNumber("PEMELIHARAAN", 2026, 7)).toBe("REQ-PML-2026-0007");
    expect(formatRequestNumber("PENGHAPUSAN", 2026, 3)).toBe("REQ-HPS-2026-0003");
  });
});
