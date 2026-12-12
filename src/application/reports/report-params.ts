import { AssetCondition, AssetStatus } from "@prisma/client";
import { z } from "zod";
import { MAX_PAGE_SIZE } from "@/application/common/pagination";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.");

export const reportQuerySchema = z.object({
  type: z.enum(["assets_by_unit", "condition_summary", "mutation_maintenance", "depreciation"]),
  subType: z.enum(["all", "mutation", "maintenance"]).optional(),
  unitId: z.string().trim().min(1).optional(),
  categoryId: z.string().trim().min(1).optional(),
  condition: z.nativeEnum(AssetCondition).optional(),
  status: z.nativeEnum(AssetStatus).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  asOfDate: isoDate.optional(),
  page: z.coerce
    .number()
    .int("Parameter page harus bilangan bulat.")
    .min(1, "Parameter page minimal 1.")
    .optional(),
  pageSize: z.coerce
    .number()
    .int("Parameter pageSize harus bilangan bulat.")
    .min(1, "Parameter pageSize minimal 1.")
    .max(MAX_PAGE_SIZE, `Parameter pageSize maksimal ${MAX_PAGE_SIZE}.`)
    .optional(),
});

export function parseReportSearchParams(url: URL) {
  const raw: Record<string, string | undefined> = {};
  for (const key of [
    "type",
    "subType",
    "unitId",
    "categoryId",
    "condition",
    "status",
    "fromDate",
    "toDate",
    "asOfDate",
    "page",
    "pageSize",
  ]) {
    const val = url.searchParams.get(key)?.trim();
    if (val) raw[key] = val;
  }
  return reportQuerySchema.safeParse(raw);
}
