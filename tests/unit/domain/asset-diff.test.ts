import { describe, expect, test } from "bun:test";
import { computeAssetDiff } from "@/domain/asset-diff";

describe("computeAssetDiff", () => {
  test("captures before and after values for changed financial and descriptive fields", () => {
    const diff = computeAssetDiff(
      {
        name: "Laptop ThinkPad",
        acquisitionDate: new Date("2024-03-10"),
        acquisitionCost: "21500000.00",
        usefulLifeYears: 4,
        residualValue: "1500000.00",
        notes: "Lama",
      },
      {
        name: "Laptop ThinkPad",
        acquisitionDate: "2024-03-15",
        acquisitionCost: 22000000,
        usefulLifeYears: 5,
        residualValue: 1500000,
        notes: "Koreksi nilai invoice",
      }
    );

    expect(diff.hasChanges).toBe(true);
    expect(diff.changedFields).toEqual([
      "acquisitionDate",
      "acquisitionCost",
      "usefulLifeYears",
      "notes",
    ]);
    expect(diff.before).toEqual({
      acquisitionDate: "2024-03-10",
      acquisitionCost: 21500000,
      usefulLifeYears: 4,
      notes: "Lama",
    });
    expect(diff.after).toEqual({
      acquisitionDate: "2024-03-15",
      acquisitionCost: 22000000,
      usefulLifeYears: 5,
      notes: "Koreksi nilai invoice",
    });
  });

  test("returns hasChanges=false when values are semantically equal", () => {
    const diff = computeAssetDiff(
      { acquisitionCost: "10000000.00", usefulLifeYears: 4, acquisitionDate: new Date("2025-01-01") },
      { acquisitionCost: 10000000, usefulLifeYears: 4, acquisitionDate: "2025-01-01" }
    );
    expect(diff.hasChanges).toBe(false);
    expect(diff.changedFields).toEqual([]);
  });
});
