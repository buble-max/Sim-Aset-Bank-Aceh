import { NextResponse } from "next/server";
import { parseReportSearchParams } from "@/application/reports/report-params";
import {
  generateReport,
  ReportAccessError,
  type ReportType,
} from "@/application/reports/report-service";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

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
    const report = await generateReport(
      prisma,
      auth.user,
      {
        ...parsed.data,
        type: parsed.data.type as ReportType,
      },
      { paginate: true }
    );
    return NextResponse.json(report);
  } catch (err) {
    if (err instanceof ReportAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    throw err;
  }
}
