import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { ReportPayload } from "@/application/reports/report-service";
import { formatRupiah } from "@/lib/utils";

export function exportReportToPdf(
  report: ReportPayload,
  printedByLabel: string
): Buffer {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  // Official Institutional Header
  doc.setFillColor(0, 107, 63); // #006B3F Bank Aceh Syariah green
  doc.rect(0, 0, 297, 22, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("PT BANK ACEH SYARIAH", 14, 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text("Sistem Informasi Manajemen Aset Terintegrasi", 14, 16);

  // Report title & metadata
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(report.title, 14, 31);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const filterText =
    Object.keys(report.filtersApplied).length > 0
      ? Object.entries(report.filtersApplied)
          .map(([k, v]) => `${k}: ${v}`)
          .join(" | ")
      : "Semua Unit & Kategori";
  doc.text(`Dicetak: ${report.generatedAt.slice(0, 19).replace("T", " ")} UTC  |  Oleh: ${printedByLabel}`, 14, 36.5);
  doc.text(`Filter: ${filterText}  |  Total Baris: ${report.rows.length}`, 14, 41);

  const head = [report.columns.map((c) => c.header)];
  const body = report.rows.map((row) =>
    report.columns.map((col) => {
      const val = row[col.key];
      if (col.format === "currency") {
        return formatRupiah(Number(val ?? 0));
      }
      return String(val ?? "");
    })
  );

  const columnStyles: Record<number, { halign: "left" | "right" }> = {};
  report.columns.forEach((col, idx) => {
    columnStyles[idx] = {
      halign: col.format === "currency" || col.format === "number" ? "right" : "left",
    };
  });

  autoTable(doc, {
    startY: 45,
    head,
    body,
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [0, 107, 63], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles,
    margin: { left: 14, right: 14 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;
  let y = Math.min(finalY + 8, 178);

  if (report.footnote) {
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(report.footnote, 14, y, { maxWidth: 268 });
    y += 10;
  }

  // Signature block
  if (y > 175) {
    doc.addPage();
    y = 25;
  }
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Disiapkan Oleh,", 30, y);
  doc.text("Disetujui Oleh,", 220, y);
  doc.text("__________________________", 22, y + 18);
  doc.text("__________________________", 212, y + 18);
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(printedByLabel, 24, y + 23);
  doc.text("Kepala Bagian Umum / Pimpinan", 214, y + 23);

  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}
