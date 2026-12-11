import { NextResponse } from "next/server";
import { AssetCondition, AssetStatus } from "@prisma/client";
import { z } from "zod";
import {
  generateReport,
  ReportAccessError,
  type ReportType,
} from "@/application/reports/report-service";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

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

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "REPORT_VIEW" });
  if (!auth.ok) return auth.response;

  const parsed = parseReportSearchParams(new URL(request.url));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Parameter filter laporan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const report = await generateReport(prisma, auth.user, {
      ...parsed.data,
      type: parsed.data.type as ReportType,
    });
    return NextResponse.json(report);
  } catch (err) {
    if (err instanceof ReportAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    throw err;
  }
}
