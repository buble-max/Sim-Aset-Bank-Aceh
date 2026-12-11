import ExcelJS from "exceljs";
import type { ReportPayload } from "@/application/reports/report-service";
import { escapeSpreadsheetCell } from "./formula-escape";

export async function exportReportToExcel(
  report: ReportPayload,
  printedByLabel: string
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SIM Aset PT Bank Aceh Syariah";
  wb.created = new Date();

  const sheet = wb.addWorksheet("Laporan Aset");

  // Header metadata rows (escaped)
  sheet.addRow([escapeSpreadsheetCell("PT BANK ACEH SYARIAH — Sistem Informasi Manajemen Aset")]);
  sheet.addRow([escapeSpreadsheetCell(report.title)]);
  sheet.addRow([
    escapeSpreadsheetCell(
      `Dicetak: ${report.generatedAt.slice(0, 19).replace("T", " ")} UTC | Oleh: ${printedByLabel}`
    ),
  ]);
  sheet.addRow([]);

  sheet.getRow(1).font = { bold: true, size: 13, color: { argb: "FF006B3F" } };
  sheet.getRow(2).font = { bold: true, size: 11 };
  sheet.getRow(3).font = { size: 9, color: { argb: "FF475569" } };

  // Table header
  const headerRow = sheet.addRow(report.columns.map((c) => escapeSpreadsheetCell(c.header)));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF006B3F" },
    };
  });

  // Data rows (formula-injection escaped for all string cells; numeric format preserved for Rupiah)
  for (const row of report.rows) {
    const values = report.columns.map((col) => {
      const val = row[col.key];
      if (col.format === "currency" || col.format === "number") {
        const num = Number(val ?? 0);
        return Number.isFinite(num) ? num : 0;
      }
      return escapeSpreadsheetCell(val);
    });
    const added = sheet.addRow(values);
    report.columns.forEach((col, idx) => {
      if (col.format === "currency") {
        added.getCell(idx + 1).numFmt = '"Rp "#,##0';
      }
    });
  }

  // Summary total row
  const summaryValues = report.columns.map((col, idx) => {
    if (idx === 0) return "TOTAL";
    if (col.format === "currency" || col.format === "number") {
      const colSum = report.rows.reduce((sum, r) => sum + (Number(r[col.key]) || 0), 0);
      return Math.round(colSum);
    }
    return "";
  });
  const totalRow = sheet.addRow(summaryValues);
  totalRow.font = { bold: true };
  report.columns.forEach((col, idx) => {
    if (col.format === "currency") {
      totalRow.getCell(idx + 1).numFmt = '"Rp "#,##0';
    }
  });

  // Reasonable column widths
  report.columns.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.format === "currency" ? 20 : 18;
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
