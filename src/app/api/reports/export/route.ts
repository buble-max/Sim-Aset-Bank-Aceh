import { NextResponse } from "next/server";
import { resolveAuditScope } from "@/application/scope/branch-scope";
import {
  generateReport,
  MAX_EXCEL_EXPORT_ROWS,
  MAX_PDF_EXPORT_ROWS,
  ReportAccessError,
  type ReportType,
} from "@/application/reports/report-service";
import { parseReportSearchParams } from "@/application/reports/report-params";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { exportReportToExcel } from "@/infrastructure/export/excel-exporter";
import { exportReportToPdf } from "@/infrastructure/export/pdf-exporter";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";
import { consumeRateLimit } from "@/infrastructure/security/rate-limit";

const EXPORT_LIMIT_PER_MIN = 15;
const EXPORT_LIMIT_PER_IP_MIN = 30;
const EXPORT_WINDOW_MS = 60 * 1000;

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "REPORT_EXPORT" });
  if (!auth.ok) return auth.response;

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const userRate = consumeRateLimit(
    "report_export",
    auth.user.id,
    EXPORT_LIMIT_PER_MIN,
    EXPORT_WINDOW_MS
  );
  if (!userRate.allowed) {
    return NextResponse.json(
      { error: "Batas frekuensi ekspor laporan tercapai. Tunggu sebentar lalu coba lagi." },
      {
        status: 429,
        headers: {
          "Retry-After": String(userRate.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const ipRate = consumeRateLimit(
    "report_export_ip",
    ip,
    EXPORT_LIMIT_PER_IP_MIN,
    EXPORT_WINDOW_MS
  );
  if (!ipRate.allowed) {
    return NextResponse.json(
      { error: "Batas frekuensi ekspor laporan dari jaringan ini tercapai. Tunggu sebentar." },
      {
        status: 429,
        headers: {
          "Retry-After": String(ipRate.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("format")?.trim().toLowerCase();
  if (format !== "pdf" && format !== "xlsx") {
    return NextResponse.json(
      { error: "Format ekspor wajib pdf atau xlsx." },
      { status: 400 }
    );
  }

  const parsed = parseReportSearchParams(url);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Parameter filter laporan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const maxExportRows = format === "pdf" ? MAX_PDF_EXPORT_ROWS : MAX_EXCEL_EXPORT_ROWS;
    const report = await generateReport(
      prisma,
      auth.user,
      { ...parsed.data, type: parsed.data.type as ReportType },
      { enforceExportLimit: true, maxExportRows }
    );

    const printedBy = `${auth.user.name} (${auth.user.nip})`;

    // Record every export in append-only audit_logs with branch/unit scope
    const auditScope = await resolveAuditScope(prisma, auth.user.unitId);
    await prisma.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: printedBy,
        action: "REPORT_EXPORTED",
        entityType: "REPORT",
        entityId: `${report.type}:${format}`,
        summary: `Ekspor laporan ${report.type} (${format.toUpperCase()}) — ${report.rows.length} baris`,
        metadata: {
          reportType: report.type,
          format,
          filters: report.filtersApplied,
          rowCount: report.rows.length,
        },
        ipAddress: ip,
        ...auditScope,
      },
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    if (format === "pdf") {
      const buffer = exportReportToPdf(report, printedBy);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="laporan-${report.type}-${dateStamp}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const buffer = await exportReportToExcel(report, printedBy);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="laporan-${report.type}-${dateStamp}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof ReportAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    throw err;
  }
}
