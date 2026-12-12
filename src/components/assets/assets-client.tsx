"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Package,
  Plus,
  Printer,
  QrCode,
  Search,
  SlidersHorizontal,
  Wallet,
  X,
} from "lucide-react";
import type { DomainUserRole } from "@/domain/rbac";
import { PaginationBar, SummaryStatGrid } from "@/components/layout/page-header";
import { StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { cn, formatRupiah } from "@/lib/utils";

interface LookupUnit {
  id: string;
  code: string;
  name: string;
}
interface LookupLocation {
  id: string;
  unitId: string;
  code: string;
  name: string;
}
interface LookupCategory {
  id: string;
  code: string;
  name: string;
  defaultUsefulLifeYears: number;
}

interface AssetRow {
  id: string;
  assetCode: string;
  name: string;
  brand: string;
  condition: string;
  status: string;
  holderName: string;
  hasPhoto?: boolean;
  acquisitionCost: number;
  category: { code: string; name: string };
  unit: { code: string; name: string };
  location: { code: string; name: string };
  depreciation: { netBookValue: number };
}

interface AssetSummary {
  totalAssets: number;
  activeAssets: number;
  attentionAssets: number;
  disposedAssets: number;
  totalAcquisitionCost: number;
  totalNetBookValue: number;
}

export function AssetsClient({ userRole }: { userRole: DomainUserRole }) {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [summary, setSummary] = useState<AssetSummary>({
    totalAssets: 0,
    activeAssets: 0,
    attentionAssets: 0,
    disposedAssets: 0,
    totalAcquisitionCost: 0,
    totalNetBookValue: 0,
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [units, setUnits] = useState<LookupUnit[]>([]);
  const [locations, setLocations] = useState<LookupLocation[]>([]);
  const [categories, setCategories] = useState<LookupCategory[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [q, setQ] = useState("");
  const [unitId, setUnitId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [condition, setCondition] = useState("");
  const [status, setStatus] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [createUnitId, setCreateUnitId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = userRole === "ADMIN_ASET" || userRole === "ADMIN_CABANG";
  const activeFilterCount = [unitId, categoryId, condition, status].filter(Boolean).length;

  useEffect(() => {
    void fetch("/api/lookups")
      .then((r) => r.json())
      .then((d) => {
        setUnits(d.units ?? []);
        setLocations(d.locations ?? []);
        setCategories(d.categories ?? []);
        if (d.units?.[0]?.id) setCreateUnitId(d.units[0].id);
      });
  }, []);

  const fetchAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (q.trim()) params.set("q", q.trim());
      if (unitId) params.set("unitId", unitId);
      if (categoryId) params.set("categoryId", categoryId);
      if (condition) params.set("condition", condition);
      if (status) params.set("status", status);
      const res = await fetch(`/api/assets?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar aset.");
        return;
      }
      setAssets(data.assets ?? []);
      if (data.summary) setSummary(data.summary);
      if (data.pagination) {
        setTotal(data.pagination.total ?? 0);
        setTotalPages(data.pagination.totalPages ?? 1);
      } else {
        setTotal((data.assets ?? []).length);
        setTotalPages(1);
      }
    } catch {
      setError("Gagal menghubungi server.");
    } finally {
      setLoading(false);
    }
  }, [q, unitId, categoryId, condition, status, page, pageSize]);

  useEffect(() => {
    void fetchAssets();
  }, [fetchAssets]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function resetFilters() {
    setUnitId("");
    setCategoryId("");
    setCondition("");
    setStatus("");
    setPage(1);
  }

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await fetch("/api/assets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: String(fd.get("name") ?? ""),
        categoryId: String(fd.get("categoryId") ?? ""),
        brand: String(fd.get("brand") ?? ""),
        model: String(fd.get("model") ?? "") || null,
        serialNumber: String(fd.get("serialNumber") ?? "") || null,
        specifications: String(fd.get("specifications") ?? "") || null,
        acquisitionDate: String(fd.get("acquisitionDate") ?? ""),
        acquisitionCost: Number(fd.get("acquisitionCost") ?? 0),
        usefulLifeYears: Number(fd.get("usefulLifeYears") ?? 0) || undefined,
        residualValue: Number(fd.get("residualValue") ?? 0),
        condition: String(fd.get("condition") ?? "BAIK"),
        unitId: String(fd.get("unitId") ?? ""),
        locationId: String(fd.get("locationId") ?? ""),
        holderName: String(fd.get("holderName") ?? ""),
        notes: String(fd.get("notes") ?? "") || null,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      asset?: { id: string; assetCode: string };
    };
    if (!res.ok) {
      setError(data.error ?? "Gagal mencatat aset baru.");
      return;
    }

    const photoFile = fd.get("photo");
    let photoWarning: string | null = null;
    if (photoFile instanceof File && photoFile.size > 0 && data.asset?.id) {
      const photoFd = new FormData();
      photoFd.append("photo", photoFile);
      const photoRes = await fetch(`/api/assets/${data.asset.id}/photo`, {
        method: "POST",
        body: photoFd,
      });
      if (!photoRes.ok) {
        const photoErr = (await photoRes.json().catch(() => ({}))) as { error?: string };
        photoWarning =
          photoErr.error ?? "Foto gagal diunggah; Anda dapat mengunggah ulang di halaman detail aset.";
      }
    }

    setNotice(
      photoWarning
        ? `Aset ${data.asset?.assetCode ?? ""} tercatat, namun unggah foto gagal: ${photoWarning}`
        : `Aset baru ${data.asset?.assetCode ?? ""} berhasil dicatat beserta token QR acak.`
    );
    form.reset();
    setShowCreate(false);
    setPage(1);
    await fetchAssets();
  }

  const filteredLocations = locations.filter((l) => l.unitId === createUnitId);

  return (
    <div className="min-w-0 space-y-5">
      {/* Horizontal Summary KPI Grid */}
      <SummaryStatGrid
        columns={4}
        items={[
          {
            label: "Total Aset Terfilter",
            value: summary.totalAssets,
            sublabel: `Perolehan: ${formatRupiah(summary.totalAcquisitionCost)}`,
            icon: <Package className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
          },
          {
            label: "Aset Aktif",
            value: summary.activeAssets,
            sublabel: summary.disposedAssets > 0 ? `${summary.disposedAssets} dihapuskan` : "Status operasional",
            icon: <CheckCircle2 className="h-4 w-4 text-[#047857]" aria-hidden="true" />,
            tone: "brand",
          },
          {
            label: "Perlu Perhatian",
            value: summary.attentionAssets,
            sublabel: "Rusak / dalam perbaikan",
            icon: <AlertTriangle className="h-4 w-4 text-[#B45309]" aria-hidden="true" />,
            tone: "warning",
          },
          {
            label: "Total Nilai Buku",
            value: formatRupiah(summary.totalNetBookValue),
            sublabel: "Garis lurus (aset aktif)",
            icon: <Wallet className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />,
            tone: "brand",
          },
        ]}
      />

      {/* Compact Single-Row Toolbar + Collapsible Filter Panel */}
      <SurfaceCard className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari kode BAS-..., nama, merek, atau pemegang..."
              className="min-h-11 w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-base sm:min-h-10 sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="asset-filter-panel"
              onClick={() => setFiltersOpen((v) => !v)}
              className={cn(
                "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors sm:min-h-10 sm:flex-none",
                filtersOpen || activeFilterCount > 0
                  ? "border-[#006B3F] bg-emerald-50 text-[#006B3F]"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              )}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>Filter</span>
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-[#006B3F] px-1.5 py-0.5 font-mono text-[10px] text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {selectedIds.length > 0 && (
              <Link
                href={`/assets/print-qr?ids=${selectedIds.join(",")}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#A16207] bg-amber-50 px-3.5 py-2 text-xs font-semibold text-[#A16207] hover:bg-amber-100 sm:min-h-10"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Cetak QR ({selectedIds.length})</span>
              </Link>
            )}

            {canCreate && (
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230] sm:min-h-10 sm:flex-none"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Catat Aset Baru</span>
              </button>
            )}
          </div>
        </div>

        {filtersOpen && (
          <div
            id="asset-filter-panel"
            className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <select
              aria-label="Filter unit"
              value={unitId}
              onChange={(e) => {
                setUnitId(e.target.value);
                setPage(1);
              }}
              className="min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
            >
              <option value="">Semua Unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {u.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter kategori"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              className="min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
            >
              <option value="">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter kondisi"
              value={condition}
              onChange={(e) => {
                setCondition(e.target.value);
                setPage(1);
              }}
              className="min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
            >
              <option value="">Semua Kondisi</option>
              <option value="BAIK">Baik</option>
              <option value="RUSAK_RINGAN">Rusak Ringan</option>
              <option value="RUSAK_BERAT">Rusak Berat</option>
            </select>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filter status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                className="min-h-11 w-full min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
              >
                <option value="">Semua Status</option>
                <option value="AKTIF">Aktif</option>
                <option value="DALAM_PERBAIKAN">Dalam Perbaikan</option>
                <option value="DIHAPUSKAN">Dihapuskan</option>
              </select>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-10"
                >
                  Reset
                </button>
              )}
            </div>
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

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      {/* Paginated Asset Table with Sticky Header inside Internal Scroll Container */}
      <SurfaceCard className="overflow-hidden">
        <div className="max-h-[60vh] overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="w-10 px-4 py-3">
                  <span className="sr-only">Pilih cetak QR</span>
                </th>
                <th className="px-4 py-3">Kode &amp; Nama Aset</th>
                <th className="px-4 py-3">Kategori</th>
                <th className="px-4 py-3">Unit / Lokasi</th>
                <th className="px-4 py-3">Kondisi &amp; Status</th>
                <th className="px-4 py-3 text-right">Nilai Buku</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Memuat data aset...
                  </td>
                </tr>
              ) : assets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada aset yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                assets.map((asset) => (
                  <tr key={asset.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${asset.assetCode}`}
                        checked={selectedIds.includes(asset.id)}
                        onChange={() => toggleSelect(asset.id)}
                        className="h-4 w-4 rounded border-slate-300 text-[#006B3F]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/assets/${asset.id}`}
                          className="font-mono text-xs font-semibold text-[#006B3F] hover:underline"
                        >
                          {asset.assetCode}
                        </Link>
                        {asset.hasPhoto && (
                          <span
                            title="Memiliki foto aset"
                            className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-[#006B3F]"
                          >
                            <Camera className="h-3 w-3" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <p className="font-medium text-slate-900">{asset.name}</p>
                      <p className="text-xs text-slate-500">
                        {asset.brand} &middot; PIC: {asset.holderName}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{asset.category.name}</td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-medium text-slate-800">
                        {asset.unit.code}
                      </p>
                      <p className="text-xs text-slate-500">{asset.location.name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={asset.condition} />
                        <StatusBadge status={asset.status} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      <p className="font-semibold text-slate-900">
                        {formatRupiah(asset.depreciation.netBookValue)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Perolehan: {formatRupiah(asset.acquisitionCost)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/assets/print-qr?ids=${asset.id}`}
                          title="Cetak Stiker QR"
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 sm:h-9 sm:w-9"
                        >
                          <QrCode className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <Link
                          href={`/assets/${asset.id}`}
                          className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:min-h-9"
                        >
                          Detail
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setPageSize(next);
            setPage(1);
          }}
          itemLabel="aset"
        />
      </SurfaceCard>

      {/* Create Asset Modal */}
      {showCreate && canCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Catat Aset Baru"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Catat Aset Baru</h2>
              <button
                type="button"
                aria-label="Tutup form"
                onClick={() => setShowCreate(false)}
                className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:h-9 sm:w-9"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="a-name" className="block text-xs font-medium text-slate-700">
                  Nama Aset
                </label>
                <input
                  id="a-name"
                  name="name"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-cat" className="block text-xs font-medium text-slate-700">
                  Kategori
                </label>
                <select
                  id="a-cat"
                  name="categoryId"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({c.defaultUsefulLifeYears} thn)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="a-brand" className="block text-xs font-medium text-slate-700">
                  Merek
                </label>
                <input
                  id="a-brand"
                  name="brand"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-model" className="block text-xs font-medium text-slate-700">
                  Model / Tipe
                </label>
                <input
                  id="a-model"
                  name="model"
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-sn" className="block text-xs font-medium text-slate-700">
                  Nomor Seri (opsional)
                </label>
                <input
                  id="a-sn"
                  name="serialNumber"
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-date" className="block text-xs font-medium text-slate-700">
                  Tanggal Perolehan
                </label>
                <input
                  id="a-date"
                  name="acquisitionDate"
                  type="date"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-cost" className="block text-xs font-medium text-slate-700">
                  Nilai Perolehan (Rp)
                </label>
                <input
                  id="a-cost"
                  name="acquisitionCost"
                  type="number"
                  min={0}
                  step="1000"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-life" className="block text-xs font-medium text-slate-700">
                  Masa Manfaat (Thn, opsional)
                </label>
                <input
                  id="a-life"
                  name="usefulLifeYears"
                  type="number"
                  min={1}
                  max={50}
                  placeholder="Ikuti default kategori"
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-res" className="block text-xs font-medium text-slate-700">
                  Nilai Residu (Rp)
                </label>
                <input
                  id="a-res"
                  name="residualValue"
                  type="number"
                  min={0}
                  defaultValue={0}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-unit" className="block text-xs font-medium text-slate-700">
                  Unit Kerja
                </label>
                <select
                  id="a-unit"
                  name="unitId"
                  required
                  value={createUnitId}
                  onChange={(e) => setCreateUnitId(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="a-loc" className="block text-xs font-medium text-slate-700">
                  Lokasi Ruangan
                </label>
                <select
                  id="a-loc"
                  name="locationId"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                >
                  {filteredLocations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="a-holder" className="block text-xs font-medium text-slate-700">
                  Pemegang Aset / PIC
                </label>
                <input
                  id="a-holder"
                  name="holderName"
                  required
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="a-cond" className="block text-xs font-medium text-slate-700">
                  Kondisi Awal
                </label>
                <select
                  id="a-cond"
                  name="condition"
                  defaultValue="BAIK"
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:min-h-10 sm:text-sm"
                >
                  <option value="BAIK">Baik</option>
                  <option value="RUSAK_RINGAN">Rusak Ringan</option>
                  <option value="RUSAK_BERAT">Rusak Berat</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="a-spec" className="block text-xs font-medium text-slate-700">
                  Spesifikasi
                </label>
                <textarea
                  id="a-spec"
                  name="specifications"
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base sm:text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="a-photo" className="block text-xs font-medium text-slate-700">
                  Foto Aset (opsional, JPEG/PNG/WebP maks. 2 MB)
                </label>
                <input
                  id="a-photo"
                  name="photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-emerald-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#006B3F]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Foto tampil di halaman pindai QR publik. Pastikan hanya memperlihatkan perangkat
                  aset tanpa layar login atau data sensitif.
                </p>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-11 cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 sm:min-h-10"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="min-h-11 cursor-pointer rounded-lg bg-[#006B3F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#005230] sm:min-h-10"
                >
                  Simpan &amp; Buat QR
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
