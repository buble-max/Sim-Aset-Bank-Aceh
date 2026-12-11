import { describe, expect, test } from "bun:test";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";

describe("calculateStraightLineDepreciation", () => {
  test("calculates mid-life depreciation accurately with residual value", () => {
    const res = calculateStraightLineDepreciation({
      acquisitionDate: "2024-01-15",
      acquisitionCost: 145_000_000,
      usefulLifeYears: 4,
      residualValue: 10_000_000,
      asOfDate: "2026-01-15",
    });

    // 24 of 48 months elapsed -> half of 135,000,000 = 67,500,000
    expect(res.elapsedMonths).toBe(24);
    expect(res.remainingMonths).toBe(24);
    expect(res.depreciableBase).toBe(135_000_000);
    expect(res.annualDepreciation).toBe(33_750_000);
    expect(res.monthlyDepreciation).toBe(2_812_500);
    expect(res.accumulatedDepreciation).toBe(67_500_000);
    expect(res.netBookValue).toBe(77_500_000);
  });

  test("handles month-end / leap-year anniversary boundary (31 Jan -> 29 Feb = 0 full months, 31 Mar = 2)", () => {
    const feb = calculateStraightLineDepreciation({
      acquisitionDate: "2024-01-31",
      acquisitionCost: 12_000_000,
      usefulLifeYears: 1,
      residualValue: 0,
      asOfDate: "2024-02-29",
    });
    expect(feb.elapsedMonths).toBe(0);
    expect(feb.accumulatedDepreciation).toBe(0);
    expect(feb.netBookValue).toBe(12_000_000);

    const mar = calculateStraightLineDepreciation({
      acquisitionDate: "2024-01-31",
      acquisitionCost: 12_000_000,
      usefulLifeYears: 1,
      residualValue: 0,
      asOfDate: "2024-03-31",
    });
    expect(mar.elapsedMonths).toBe(2);
    expect(mar.accumulatedDepreciation).toBe(2_000_000);
    expect(mar.netBookValue).toBe(10_000_000);
  });

  test("clamps elapsedMonths to 0 when asOfDate is before acquisitionDate", () => {
    const res = calculateStraightLineDepreciation({
      acquisitionDate: "2026-06-01",
      acquisitionCost: 24_000_000,
      usefulLifeYears: 4,
      residualValue: 0,
      asOfDate: "2026-01-01",
    });
    expect(res.elapsedMonths).toBe(0);
    expect(res.accumulatedDepreciation).toBe(0);
    expect(res.netBookValue).toBe(24_000_000);
  });

  test("stops depreciation at disposedAt when asset is disposed before asOfDate", () => {
    const res = calculateStraightLineDepreciation({
      acquisitionDate: "2024-01-01",
      acquisitionCost: 48_000_000,
      usefulLifeYears: 4,
      residualValue: 0,
      asOfDate: "2026-12-01",
      disposedAt: "2025-01-01",
    });
    expect(res.elapsedMonths).toBe(12);
    expect(res.accumulatedDepreciation).toBe(12_000_000);
    expect(res.netBookValue).toBe(36_000_000);
  });

  test("caps depreciation at depreciableBase and floors NBV at residualValue when fully depreciated", () => {
    const res = calculateStraightLineDepreciation({
      acquisitionDate: "2018-01-01",
      acquisitionCost: 50_000_000,
      usefulLifeYears: 4,
      residualValue: 5_000_000,
      asOfDate: "2026-12-10",
    });
    expect(res.elapsedMonths).toBe(48);
    expect(res.remainingMonths).toBe(0);
    expect(res.accumulatedDepreciation).toBe(45_000_000);
    expect(res.netBookValue).toBe(5_000_000);
  });
});
