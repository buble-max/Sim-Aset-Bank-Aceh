"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Package,
  TrendingDown,
  Wallet,
  Wrench,
} from "lucide-react";
import type { DomainUserRole } from "@/domain/rbac";
import type { ReportPayload, ReportType } from "@/application/reports/report-service";
import {
  PaginationBar,
  SummaryStatGrid,
  type SummaryStatItem,
} from "@/components/layout/page-header";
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

type MutationSubTab = "all" | "mutation" | "maintenance";

const MUTATION_SUB_TABS: { key: MutationSubTab; label: string }[] = [
  { key: "all", label: "Semua Aktivitas" },
  { key: "mutation", label: "Riwayat Mutasi" },
  { key: "maintenance", label: "Riwayat Pemeliharaan" },
];

function buildReportSummaryItems(report: ReportPayload): SummaryStatItem[] {
  const s = report.summary ?? {};
  if (report.type === "assets_by_unit") {
    return [
      {
        label: "Total Aset Terfilter",
        value: s.totalCount ?? 0,
        icon: <Package className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
      },
      {
        label: "Total Nilai Perolehan",
        value: formatRupiah(s.totalAcquisitionCost ?? 0),
        sublabel: "Aset aktif dalam filter",
        icon: <Wallet className="h-4 w-4 text-slate-600" aria-hidden="true" />,
      },
      {
        label: "Total Nilai Buku",
        value: formatRupiah(s.totalNetBookValue ?? 0),
        sublabel: "Metode garis lurus",
        icon: <TrendingDown className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
        tone: "brand",
      },
    ];
  }
  if (report.type === "condition_summary") {
    return [
      {
        label: "Total Aset Aktif",
        value: s.totalCount ?? 0,
        icon: <Package className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
      },
      {
        label: "Kondisi Baik",
        value: s.totalBaik ?? 0,
        icon: <CheckCircle2 className="h-4 w-4 text-[#047857]" aria-hidden="true" />,
        tone: "brand",
      },
      {
        label: "Rusak Ringan / Berat",
        value: `${s.totalRusakRingan ?? 0} / ${s.totalRusakBerat ?? 0}`,
        icon: <AlertTriangle className="h-4 w-4 text-[#B45309]" aria-hidden="true" />,
        tone: "warning",
      },
      {
        label: "Total Nilai Buku",
        value: formatRupiah(s.totalNetBookValue ?? 0),
        icon: <Wallet className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
        tone: "brand",
      },
    ];
  }
  if (report.type === "mutation_maintenance") {
    return [
      {
        label: "Total Aktivitas",
        value: s.totalCount ?? 0,
        icon: <ArrowLeftRight className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
      },
      {
        label: "Mutasi Dieksekusi",
        value: s.totalMutations ?? 0,
        icon: <ArrowLeftRight className="h-4 w-4 text-slate-600" aria-hidden="true" />,
      },
      {
        label: "Catatan Pemeliharaan",
        value: s.totalMaintenance ?? 0,
        icon: <Wrench className="h-4 w-4 text-[#A16207]" aria-hidden="true" />,
        tone: "warning",
      },
      {
        label: "Total Biaya Pemeliharaan",
        value: formatRupiah(s.totalMaintenanceCost ?? 0),
        icon: <Wallet className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
        tone: "brand",
      },
    ];
  }
  return [
    {
      label: "Total Aset",
      value: s.totalCount ?? 0,
      icon: <Package className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
    },
    {
      label: "Total Nilai Perolehan",
      value: formatRupiah(s.totalAcquisitionCost ?? 0),
      icon: <Wallet className="h-4 w-4 text-slate-600" aria-hidden="true" />,
    },
    {
      label: "Akumulasi Penyusutan",
      value: formatRupiah(s.totalAccumulatedDepreciation ?? 0),
      icon: <TrendingDown className="h-4 w-4 text-[#B45309]" aria-hidden="true" />,
      tone: "warning",
    },
    {
      label: "Total Nilai Buku",
      value: formatRupiah(s.totalNetBookValue ?? 0),
      icon: <Wallet className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
      tone: "brand",
    },
  ];
}

export function ReportsClient({
  canExport,
  userRole,
}: {
  canExport: boolean;
  userRole: DomainUserRole;
}) {
  const [type, setType] = useState<ReportType>("assets_by_unit");
  const [subType, setSubType] = useState<MutationSubTab>("all");
  const [unitId, setUnitId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [asOfDate, setAsOfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [units, setUnits] = useState<LookupUnit[]>([]);
  const [categories, setCategories] = useState<LookupCategory[]>([]);
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const showUnitSelector =
    userRole !== "STAF_UNIT" && userRole !== "STAF_KCP" && userRole !== "KEPALA_KCP";

  useEffect(() => {
    void fetch("/api/lookups")
      .then((r) => r.json())
      .then((d) => {
        setUnits(d.units ?? []);
        setCategories(d.categories ?? []);
      });
  }, []);

  const buildFilterParams = useCallback(() => {
    const p = new URLSearchParams({ type });
    if (unitId) p.set("unitId", unitId);
    if (categoryId && type !== "mutation_maintenance") p.set("categoryId", categoryId);
    if (type === "depreciation" && asOfDate) p.set("asOfDate", asOfDate);
    if (type === "mutation_maintenance") {
      if (subType !== "all") p.set("subType", subType);
      if (fromDate) p.set("fromDate", fromDate);
      if (toDate) p.set("toDate", toDate);
    }
    return p;
  }, [type, subType, unitId, categoryId, asOfDate, fromDate, toDate]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const params = buildFilterParams();
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));

    void fetch(`/api/reports?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setError(data.error ?? "Gagal memuat laporan.");
          setReport(null);
          return;
        }
        setReport(data);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setError("Gagal menghubungi server.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [buildFilterParams, page, pageSize]);

  // Export ALWAYS uses full filtered dataset (no page/pageSize) -> PDF & Excel unchanged
  function getExportUrl(format: "pdf" | "xlsx") {
    const params = buildFilterParams();
    params.delete("subType");
    params.set("format", format);
    return `/api/reports/export?${params.toString()}`;
  }

  const summaryItems = report ? buildReportSummaryItems(report) : [];

  return (
    <div className="min-w-0 space-y-5">
      {/* Horizontal Report Tabs */}
      <div
        role="tablist"
        aria-label="Jenis laporan"
        className="flex gap-2 overflow-x-auto border-b border-slate-200 pb-3"
      >
        {REPORT_TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={type === t.key}
            type="button"
            onClick={() => {
              setType(t.key);
              setPage(1);
            }}
            className={cn(
              "min-h-11 shrink-0 cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:min-h-10 sm:text-sm",
              type === t.key
                ? "bg-[#006B3F] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Horizontal Summary Grid */}
      {report && (
        <SummaryStatGrid
          columns={summaryItems.length === 3 ? 3 : 4}
          items={summaryItems}
        />
      )}

      {/* Compact Single-Row Filters + Export Actions */}
      <SurfaceCard className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
            {showUnitSelector && (
              <div className="min-w-0">
                <label htmlFor="r-unit" className="block text-xs font-medium text-slate-600">
                  Unit / Cabang (Rollup)
                </label>
                <select
                  id="r-unit"
                  value={unitId}
                  onChange={(e) => {
                    setUnitId(e.target.value);
                    setPage(1);
                  }}
                  className="mt-1 min-h-11 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm lg:w-64"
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
              <div className="min-w-0">
                <label htmlFor="r-cat" className="block text-xs font-medium text-slate-600">
                  Kategori
                </label>
                <select
                  id="r-cat"
                  value={categoryId}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    setPage(1);
                  }}
                  className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm lg:w-44"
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
              <div className="min-w-0">
                <label htmlFor="r-asof" className="block text-xs font-medium text-slate-600">
                  Tanggal Cut-Off
                </label>
                <input
                  id="r-asof"
                  type="date"
                  value={asOfDate}
                  onChange={(e) => {
                    setAsOfDate(e.target.value);
                    setPage(1);
                  }}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm lg:w-44"
                />
              </div>
            )}

            {type === "mutation_maintenance" && (
              <>
                <div className="min-w-0">
                  <label htmlFor="r-from" className="block text-xs font-medium text-slate-600">
                    Dari Tanggal
                  </label>
                  <input
                    id="r-from"
                    type="date"
                    value={fromDate}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                    className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm lg:w-40"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="r-to" className="block text-xs font-medium text-slate-600">
                    Sampai Tanggal
                  </label>
                  <input
                    id="r-to"
                    type="date"
                    value={toDate}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                    className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm lg:w-40"
                  />
                </div>
              </>
            )}
          </div>

          {canExport && (
            <div className="flex shrink-0 flex-wrap gap-2">
              <a
                href={getExportUrl("pdf")}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#006B3F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#005230] sm:min-h-10 sm:flex-none"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Unduh PDF</span>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href={getExportUrl("xlsx")}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#006B3F] bg-white px-3.5 py-2 text-xs font-semibold text-[#006B3F] hover:bg-emerald-50 sm:min-h-10 sm:flex-none"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>Unduh Excel</span>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>

        {type === "mutation_maintenance" && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
            {MUTATION_SUB_TABS.map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => {
                  setSubType(st.key);
                  setPage(1);
                }}
                className={cn(
                  "min-h-11 cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold sm:min-h-8",
                  subType === st.key
                    ? "bg-emerald-50 text-[#006B3F] ring-1 ring-[#006B3F]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                )}
              >
                {st.label}
              </button>
            ))}
          </div>
        )}
      </SurfaceCard>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading || !report ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">
          Memuat laporan...
        </SurfaceCard>
      ) : (
        <SurfaceCard className="overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-base font-bold text-slate-900">{report.title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Total {report.pagination?.total ?? report.rows.length} baris dalam cakupan filter.
            </p>
          </div>
          <div className="max-h-[55vh] overflow-x-auto overflow-y-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 uppercase text-slate-600 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                <tr>
                  {report.columns.map((c) => (
                    <th
                      key={c.key}
                      className={cn(
                        "whitespace-nowrap px-3.5 py-3",
                        c.format === "currency" || c.format === "number"
                          ? "text-right"
                          : "text-left"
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
                    <td
                      colSpan={report.columns.length}
                      className="px-4 py-8 text-center text-slate-500"
                    >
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
                              ? "whitespace-nowrap text-right font-mono tabular-nums text-slate-900"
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
          </div>
          {report.pagination && (
            <PaginationBar
              page={report.pagination.page}
              totalPages={report.pagination.totalPages}
              total={report.pagination.total}
              pageSize={report.pagination.pageSize}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next);
                setPage(1);
              }}
              itemLabel="baris"
            />
          )}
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
