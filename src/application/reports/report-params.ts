import { AssetCondition, AssetStatus } from "@prisma/client";
import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.");

export const reportQuerySchema = z.object({
  type: z.enum(["assets_by_unit", "condition_summary", "mutation_maintenance", "depreciation"]),
  unitId: z.string().trim().min(1).optional(),
  categoryId: z.string().trim().min(1).optional(),
  condition: z.nativeEnum(AssetCondition).optional(),
  status: z.nativeEnum(AssetStatus).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  asOfDate: isoDate.optional(),
});

export function parseReportSearchParams(url: URL) {
  const raw: Record<string, string | undefined> = {};
  for (const key of [
    "type",
    "unitId",
    "categoryId",
    "condition",
    "status",
    "fromDate",
    "toDate",
    "asOfDate",
  ]) {
    const val = url.searchParams.get(key)?.trim();
    if (val) raw[key] = val;
  }
  return reportQuerySchema.safeParse(raw);
}
