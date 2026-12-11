"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Download, FileSpreadsheet, FileText } from "lucide-react";
import type { DomainUserRole } from "@/domain/rbac";
import type { ReportPayload, ReportType } from "@/application/reports/report-service";
import { SurfaceCard } from "@/components/ui/primitives";
import { cn, formatRupiah } from "@/lib/utils";

interface LookupUnit {
  id: string;
  code: string;
  name: string;
}
interface LookupCategory {
  id: string;
  code: string;
  name: string;
}

const REPORT_TABS: { key: ReportType; label: string }[] = [
  { key: "assets_by_unit", label: "Daftar Aset per Unit" },
  { key: "condition_summary", label: "Rekap Kondisi" },
  { key: "mutation_maintenance", label: "Mutasi & Pemeliharaan" },
  { key: "depreciation", label: "Penyusutan Garis Lurus" },
];

export function ReportsClient({
  canExport,
  userRole,
}: {
  canExport: boolean;
  userRole: DomainUserRole;
}) {
  const [type, setType] = useState<ReportType>("assets_by_unit");
  const [unitId, setUnitId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [asOfDate, setAsOfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [units, setUnits] = useState<LookupUnit[]>([]);
  const [categories, setCategories] = useState<LookupCategory[]>([]);
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/lookups")
      .then((r) => r.json())
      .then((d) => {
        setUnits(d.units ?? []);
        setCategories(d.categories ?? []);
      });
  }, []);

  const buildParams = useCallback(() => {
    const p = new URLSearchParams({ type });
    if (unitId) p.set("unitId", unitId);
    if (categoryId && type !== "mutation_maintenance") p.set("categoryId", categoryId);
    if (type === "depreciation" && asOfDate) p.set("asOfDate", asOfDate);
    if (type === "mutation_maintenance") {
      if (fromDate) p.set("fromDate", fromDate);
      if (toDate) p.set("toDate", toDate);
    }
    return p;
  }, [type, unitId, categoryId, asOfDate, fromDate, toDate]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports?${buildParams().toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat laporan.");
        setReport(null);
        return;
      }
      setReport(data);
    } catch {
      setError("Gagal menghubungi server.");
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  function getExportUrl(format: "pdf" | "xlsx") {
    const params = buildParams();
    params.set("format", format);
    return `/api/reports/export?${params.toString()}`;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {REPORT_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setType(t.key)}
            className={cn(
              "min-h-10 cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm",
              type === t.key
                ? "bg-[#006B3F] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters + Export Actions */}
      <SurfaceCard className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            {userRole !== "STAF_UNIT" && (
              <div>
                <label htmlFor="r-unit" className="block text-xs font-medium text-slate-600">
                  Unit / Cabang (Rollup)
                </label>
                <select
                  id="r-unit"
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Semua Unit</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {type !== "mutation_maintenance" && (
              <div>
                <label htmlFor="r-cat" className="block text-xs font-medium text-slate-600">
                  Kategori
                </label>
                <select
                  id="r-cat"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Semua Kategori</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {type === "depreciation" && (
              <div>
                <label htmlFor="r-asof" className="block text-xs font-medium text-slate-600">
                  Tanggal Cut-Off
                </label>
                <input
                  id="r-asof"
                  type="date"
                  value={asOfDate}
                  onChange={(e) => setAsOfDate(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            )}

            {type === "mutation_maintenance" && (
              <>
                <div>
                  <label htmlFor="r-from" className="block text-xs font-medium text-slate-600">
                    Dari Tanggal
                  </label>
                  <input
                    id="r-from"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="r-to" className="block text-xs font-medium text-slate-600">
                    Sampai Tanggal
                  </label>
                  <input
                    id="r-to"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </>
            )}
          </div>

          {canExport && (
            <div className="flex flex-wrap gap-2">
              <a
                href={getExportUrl("pdf")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#006B3F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#005230]"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Unduh PDF</span>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href={getExportUrl("xlsx")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#006B3F] bg-white px-3.5 py-2 text-xs font-semibold text-[#006B3F] hover:bg-emerald-50"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>Unduh Excel</span>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      </SurfaceCard>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading || !report ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">Memuat laporan...</SurfaceCard>
      ) : (
        <SurfaceCard className="overflow-x-auto">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">{report.title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Menampilkan {report.rows.length} baris data.
            </p>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
              <tr>
                {report.columns.map((c) => (
                  <th
                    key={c.key}
                    className={cn(
                      "px-3.5 py-3",
                      c.format === "currency" || c.format === "number" ? "text-right" : "text-left"
                    )}
                  >
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.length === 0 ? (
                <tr>
                  <td colSpan={report.columns.length} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada data untuk filter ini.
                  </td>
                </tr>
              ) : (
                report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {report.columns.map((c) => (
                      <td
                        key={c.key}
                        className={cn(
                          "px-3.5 py-2.5",
                          c.format === "currency" || c.format === "number"
                            ? "text-right font-mono tabular-nums text-slate-900"
                            : "text-slate-800"
                        )}
                      >
                        {c.format === "currency"
                          ? formatRupiah(Number(row[c.key] ?? 0))
                          : String(row[c.key] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {report.footnote && (
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              {report.footnote}
            </div>
          )}
        </SurfaceCard>
      )}
    </div>
  );
}
