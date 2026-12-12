import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { runDemoSeed } from "../../prisma/seed";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";
import { resetRateLimitStore } from "@/infrastructure/security/rate-limit";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 9 — Dashboard, 4 Reports, PDF/Excel Export (Formula-Safe + Audit) & Audit Logs (asset_bank_test)", () => {
  let adminToken = "";
  let stafToken = "";
  let kabagToken = "";
  let auditorToken = "";
  let kpUnitId = "";
  let kpTiUnitId = "";

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;
  let getDashboard: typeof import("@/app/api/dashboard/route").GET;
  let getReports: typeof import("@/app/api/reports/route").GET;
  let exportReports: typeof import("@/app/api/reports/export/route").GET;
  let getAuditLogs: typeof import("@/app/api/audit-logs/route").GET;
  let deleteAuditLogs: typeof import("@/app/api/audit-logs/route").DELETE;

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;
    getDashboard = (await import("@/app/api/dashboard/route")).GET;
    getReports = (await import("@/app/api/reports/route")).GET;
    exportReports = (await import("@/app/api/reports/export/route")).GET;
    getAuditLogs = (await import("@/app/api/audit-logs/route")).GET;
    deleteAuditLogs = (await import("@/app/api/audit-logs/route")).DELETE;

    await runDemoSeed(prisma);

    const [admin, staf, kabag, auditor, kp, kpTi] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "kabag@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KP" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KP-TI" } }),
    ]);

    kpUnitId = kp.id;
    kpTiUnitId = kpTi.id;

    adminToken = (await createSession(prisma, admin.id)).rawToken;
    stafToken = (await createSession(prisma, staf.id)).rawToken;
    kabagToken = (await createSession(prisma, kabag.id)).rawToken;
    auditorToken = (await createSession(prisma, auditor.id)).rawToken;

    // Update one asset name to a spreadsheet formula payload to test Excel formula injection escaping
    await prisma.asset.update({
      where: { assetCode: "BAS-ELK-2024-0002" },
      data: { notes: "=CMD|' /C calc'!A0" },
    });
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("rejects unauthenticated (401), invalid filters (400), cross-unit STAF_UNIT (403), and STAF_UNIT export/audit (403)", async () => {
    expect((await getDashboard(buildTestRequest("/api/dashboard"))).status).toBe(401);
    expect((await getReports(buildTestRequest("/api/reports?type=assets_by_unit"))).status).toBe(401);
    expect(
      (await exportReports(buildTestRequest("/api/reports/export?type=assets_by_unit&format=pdf")))
        .status
    ).toBe(401);
    expect((await getAuditLogs(buildTestRequest("/api/audit-logs"))).status).toBe(401);

    // Invalid report type / invalid date filter -> 400
    expect(
      (
        await getReports(
          buildTestRequest("/api/reports?type=invalid_type", { cookieToken: auditorToken })
        )
      ).status
    ).toBe(400);
    expect(
      (
        await getReports(
          buildTestRequest("/api/reports?type=depreciation&asOfDate=not-a-date", {
            cookieToken: auditorToken,
          })
        )
      ).status
    ).toBe(400);

    // STAF_UNIT (KC-BNA) trying to filter KP-TI report -> 403
    expect(
      (
        await getReports(
          buildTestRequest(`/api/reports?type=assets_by_unit&unitId=${kpTiUnitId}`, {
            cookieToken: stafToken,
          })
        )
      ).status
    ).toBe(403);

    // STAF_UNIT blocked from exporting reports and reading audit logs -> 403
    expect(
      (
        await exportReports(
          buildTestRequest("/api/reports/export?type=assets_by_unit&format=pdf", {
            cookieToken: stafToken,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (await getAuditLogs(buildTestRequest("/api/audit-logs", { cookieToken: stafToken }))).status
    ).toBe(403);

    // Audit logs DELETE returns 405
    expect(
      (
        await deleteAuditLogs(
          buildTestRequest("/api/audit-logs", { method: "DELETE", cookieToken: adminToken })
        )
      ).status
    ).toBe(405);
  });

  test("parent unit filter (KP) rolls up child divisions, depreciation matches domain formula, and NO sensitive fields leak", async () => {
    const res = await getReports(
      buildTestRequest(`/api/reports?type=assets_by_unit&unitId=${kpUnitId}`, {
        cookieToken: auditorToken,
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      rows: Array<{ unitCode: string; assetCode: string }>;
      summary: { totalCount: number };
    };
    expect(json.summary.totalCount).toBeGreaterThan(0);
    const unitCodes = new Set(json.rows.map((r) => r.unitCode));
    expect(unitCodes.has("KP-TI")).toBe(true);
    expect(unitCodes.has("KP-UMUM")).toBe(true);
    expect(unitCodes.has("KC-BNA")).toBe(false);

    // Ensure sensitive fields never appear in report output
    const serialized = JSON.stringify(json);
    expect(serialized).not.toContain("qrToken");
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("tokenHash");

    // Verify depreciation report matches src/domain/depreciation.ts exactly
    const asOfDate = "2026-01-15";
    const depRes = await getReports(
      buildTestRequest(`/api/reports?type=depreciation&asOfDate=${asOfDate}`, {
        cookieToken: auditorToken,
      })
    );
    expect(depRes.status).toBe(200);
    const depJson = (await depRes.json()) as {
      rows: Array<{ assetCode: string; netBookValue: number; accumulatedDepreciation: number }>;
    };
    const serverRow = depJson.rows.find((r) => r.assetCode === "BAS-ELK-2024-0001");
    const expected = calculateStraightLineDepreciation({
      acquisitionDate: "2024-01-15",
      acquisitionCost: 145_000_000,
      usefulLifeYears: 4,
      residualValue: 10_000_000,
      asOfDate,
    });
    expect(serverRow?.netBookValue).toBe(expected.netBookValue);
    expect(serverRow?.accumulatedDepreciation).toBe(expected.accumulatedDepreciation);

    // Dashboard unit scoping: STAF_UNIT gets fewer assets than bank-wide AUDITOR
    const [dashStaf, dashAudit] = await Promise.all([
      getDashboard(buildTestRequest("/api/dashboard", { cookieToken: stafToken })),
      getDashboard(buildTestRequest("/api/dashboard", { cookieToken: auditorToken })),
    ]);
    const dStaf = (await dashStaf.json()) as { kpis: { totalActiveAssets: number } };
    const dAudit = (await dashAudit.json()) as { kpis: { totalActiveAssets: number } };
    expect(dStaf.kpis.totalActiveAssets).toBeGreaterThan(0);
    expect(dStaf.kpis.totalActiveAssets).toBeLessThan(dAudit.kpis.totalActiveAssets);
  });

  test("exports valid PDF and formula-escaped Excel, logs REPORT_EXPORTED to audit_logs, and enforces export rate limit", async () => {
    resetRateLimitStore();

    // 1. PDF export by AUDITOR
    const pdfRes = await exportReports(
      buildTestRequest("/api/reports/export?type=depreciation&format=pdf&asOfDate=2026-12-10", {
        cookieToken: auditorToken,
      })
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toContain("application/pdf");
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe("%PDF-");

    // 2. Excel export by KEPALA_BAGIAN -> verify ZIP magic header + formula cell escaped!
    const xlsxRes = await exportReports(
      buildTestRequest("/api/reports/export?type=assets_by_unit&format=xlsx", {
        cookieToken: kabagToken,
      })
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    const xlsxBuffer = Buffer.from(await xlsxRes.arrayBuffer());
    expect(xlsxBuffer.slice(0, 2).toString("utf8")).toBe("PK");

    // Parse generated workbook to verify formula injection payload was escaped with leading '
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    let foundEscapedNote = false;
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        if (typeof cell.value === "string" && cell.value.includes("CMD|")) {
          expect(cell.value.startsWith("'=")).toBe(true);
          foundEscapedNote = true;
        }
      });
    });
    expect(foundEscapedNote).toBe(true);

    // 3. Verify REPORT_EXPORTED recorded in audit_logs
    const exportAudits = await prisma.auditLog.findMany({
      where: { action: "REPORT_EXPORTED" },
    });
    expect(exportAudits.length).toBeGreaterThanOrEqual(2);

    // 4. Verify audit-logs API pagination works for AUDITOR
    const auditRes = await getAuditLogs(
      buildTestRequest("/api/audit-logs?action=REPORT_EXPORTED&page=1&pageSize=10", {
        cookieToken: auditorToken,
      })
    );
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as {
      logs: Array<{ action: string }>;
      total: number;
    };
    expect(auditJson.total).toBeGreaterThanOrEqual(2);
    expect(auditJson.logs.every((l) => l.action === "REPORT_EXPORTED")).toBe(true);

    // 5. Verify server-side pagination + max pageSize=100 enforcement across /api/assets, /api/requests, /api/reports, /api/audit-logs
    const getAssets = (await import("@/app/api/assets/route")).GET;
    const getRequests = (await import("@/app/api/requests/route")).GET;

    const assetsP1 = await getAssets(
      buildTestRequest("/api/assets?page=1&pageSize=10", { cookieToken: auditorToken })
    );
    expect(assetsP1.status).toBe(200);
    const aP1Json = (await assetsP1.json()) as {
      assets: Array<{ id: string }>;
      pagination: { page: number; pageSize: number; total: number; totalPages: number };
      summary: { totalAssets: number; totalNetBookValue: number };
    };
    expect(aP1Json.assets.length).toBe(10);
    expect(aP1Json.pagination.total).toBeGreaterThanOrEqual(26);
    expect(aP1Json.pagination.totalPages).toBeGreaterThanOrEqual(3);
    expect(aP1Json.summary.totalAssets).toBe(aP1Json.pagination.total);

    const assetsP2 = await getAssets(
      buildTestRequest("/api/assets?page=2&pageSize=10", { cookieToken: auditorToken })
    );
    const aP2Json = (await assetsP2.json()) as { assets: Array<{ id: string }> };
    expect(aP2Json.assets.length).toBe(10);
    expect(aP2Json.assets[0]?.id).not.toBe(aP1Json.assets[0]?.id);

    const reportPaged = await getReports(
      buildTestRequest("/api/reports?type=assets_by_unit&page=1&pageSize=5", {
        cookieToken: auditorToken,
      })
    );
    expect(reportPaged.status).toBe(200);
    const rPagedJson = (await reportPaged.json()) as {
      rows: unknown[];
      summary: { totalCount: number };
      pagination: { page: number; pageSize: number; total: number; totalPages: number };
    };
    expect(rPagedJson.rows.length).toBe(5);
    expect(rPagedJson.pagination.total).toBe(rPagedJson.summary.totalCount);
    expect(rPagedJson.summary.totalCount).toBeGreaterThanOrEqual(26);

    // Reject pageSize > 100 across all paginated endpoints
    expect(
      (await getAssets(buildTestRequest("/api/assets?pageSize=101", { cookieToken: auditorToken }))).status
    ).toBe(400);
    expect(
      (await getRequests(buildTestRequest("/api/requests?pageSize=101", { cookieToken: kabagToken }))).status
    ).toBe(400);
    expect(
      (
        await getReports(
          buildTestRequest("/api/reports?type=assets_by_unit&pageSize=101", {
            cookieToken: auditorToken,
          })
        )
      ).status
    ).toBe(400);
    expect(
      (await getAuditLogs(buildTestRequest("/api/audit-logs?pageSize=101", { cookieToken: auditorToken }))).status
    ).toBe(400);

    // 5. Export rate limit: 15/min per user -> 16th returns 429
    resetRateLimitStore();
    for (let i = 0; i < 15; i++) {
      const r = await exportReports(
        buildTestRequest("/api/reports/export?type=condition_summary&format=pdf", {
          cookieToken: adminToken,
        })
      );
      expect(r.status).toBe(200);
    }
    const blocked = await exportReports(
      buildTestRequest("/api/reports/export?type=condition_summary&format=pdf", {
        cookieToken: adminToken,
      })
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);

    // 6. Export row cap enforcement (PDF=1000, Excel=2000) protects low-RAM servers
    const {
      generateReport,
      MAX_EXCEL_EXPORT_ROWS,
      MAX_PDF_EXPORT_ROWS,
    } = await import("@/application/reports/report-service");
    expect(MAX_PDF_EXPORT_ROWS).toBe(1000);
    expect(MAX_EXCEL_EXPORT_ROWS).toBe(2000);

    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@demo.bankaceh.local" },
      include: { unit: { select: { code: true, name: true, type: true } } },
    });
    await expect(
      generateReport(
        prisma,
        {
          id: adminUser.id,
          nip: adminUser.nip,
          name: adminUser.name,
          email: adminUser.email,
          role: adminUser.role,
          unitId: adminUser.unitId,
          unitCode: adminUser.unit.code,
          unitName: adminUser.unit.name,
          unitType: adminUser.unit.type,
        },
        { type: "assets_by_unit" },
        { enforceExportLimit: true, maxExportRows: 5 }
      )
    ).rejects.toThrow(/melebihi batas ekspor \(5 baris\)/i);
  }, 45_000);
});
