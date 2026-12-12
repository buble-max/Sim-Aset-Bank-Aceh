"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Plus, Wrench, X } from "lucide-react";
import type { DomainUserRole } from "@/domain/rbac";
import { StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { formatDateId, formatRupiah } from "@/lib/utils";

interface MaintenanceItem {
  id: string;
  type: "TERJADWAL" | "PERBAIKAN";
  status: string;
  scheduledDate: string;
  completedDate: string | null;
  vendorName: string | null;
  description: string;
  cost: number;
  conditionAfter: string | null;
  asset: { id: string; assetCode: string; name: string; unit: { code: string } };
  request?: { requestNumber: string } | null;
}

interface LookupAsset {
  id: string;
  assetCode: string;
  name: string;
  status: string;
}

export function MaintenanceClient({ userRole }: { userRole: DomainUserRole }) {
  const [records, setRecords] = useState<MaintenanceItem[]>([]);
  const [assets, setAssets] = useState<LookupAsset[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canManage = userRole === "ADMIN_ASET" || userRole === "ADMIN_CABANG";

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, aRes] = await Promise.all([fetch("/api/maintenance"), fetch("/api/assets")]);
      const [mData, aData] = await Promise.all([mRes.json(), aRes.json()]);
      setRecords(mData.records ?? []);
      setAssets((aData.assets ?? []).filter((a: LookupAsset) => a.status !== "DIHAPUSKAN"));
    } catch {
      setError("Gagal memuat catatan pemeliharaan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateScheduled(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await fetch("/api/maintenance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assetId: String(fd.get("assetId") ?? ""),
        type: "TERJADWAL",
        scheduledDate: String(fd.get("scheduledDate") ?? ""),
        vendorName: String(fd.get("vendorName") ?? "") || null,
        description: String(fd.get("description") ?? ""),
        cost: Number(fd.get("cost") ?? 0),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Gagal menjadwalkan pemeliharaan.");
      return;
    }
    setNotice("Jadwal pemeliharaan preventif berhasil disimpan.");
    form.reset();
    setShowCreate(false);
    await loadAll();
  }

  async function updateStatus(
    id: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/maintenance/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Gagal memperbarui status pemeliharaan.");
      return;
    }
    setNotice(successMsg);
    await loadAll();
  }

  return (
    <div className="space-y-5">
      {canManage && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Jadwalkan Pemeliharaan Preventif</span>
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <SurfaceCard className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Aset</th>
              <th className="px-4 py-3">Tipe &amp; Deskripsi</th>
              <th className="px-4 py-3">Jadwal / Selesai</th>
              <th className="px-4 py-3 text-right">Biaya</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">Memuat data...</td>
              </tr>
            ) : records.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Belum ada catatan pemeliharaan.
                </td>
              </tr>
            ) : (
              records.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-semibold text-[#006B3F]">{r.asset.assetCode}</p>
                    <p className="font-medium text-slate-900">{r.asset.name}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs font-semibold text-slate-700">{r.type}</span>
                    {r.request && (
                      <span className="ml-2 font-mono text-[11px] text-slate-500">
                        ({r.request.requestNumber})
                      </span>
                    )}
                    <p className="mt-0.5 text-xs text-slate-600">{r.description}</p>
                    {r.vendorName && <p className="text-[11px] text-slate-500">Vendor: {r.vendorName}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <p>Jadwal: {formatDateId(r.scheduledDate)}</p>
                    {r.completedDate && <p>Selesai: {formatDateId(r.completedDate)}</p>}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                    {formatRupiah(r.cost)}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {canManage && !["SELESAI", "DIBATALKAN"].includes(r.status) ? (
                      <button
                        type="button"
                        onClick={() => {
                          const costInput = window.prompt("Realisasi biaya pemeliharaan (Rp):", String(r.cost));
                          if (costInput === null) return;
                          void updateStatus(
                            r.id,
                            {
                              status: "SELESAI",
                              cost: Number(costInput) || 0,
                              conditionAfter: "BAIK",
                            },
                            "Pemeliharaan ditandai selesai & status aset dipulihkan."
                          );
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#006B3F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#005230]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Selesaikan</span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </SurfaceCard>

      {showCreate && canManage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-[#006B3F]" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900">Jadwalkan Pemeliharaan Preventif</h2>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="cursor-pointer text-slate-500">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCreateScheduled} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="m-asset" className="block text-xs font-medium text-slate-700">Aset</label>
                <select id="m-asset" name="assetId" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.assetCode} — {a.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="m-date" className="block text-xs font-medium text-slate-700">Tanggal Jadwal</label>
                <input id="m-date" name="scheduledDate" type="date" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
              </div>
              <div>
                <label htmlFor="m-vendor" className="block text-xs font-medium text-slate-700">Vendor / Teknisi (opsional)</label>
                <input id="m-vendor" name="vendorName" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="m-cost" className="block text-xs font-medium text-slate-700">Estimasi Biaya (Rp)</label>
                <input id="m-cost" name="cost" type="number" min={0} defaultValue={0} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
              </div>
              <div>
                <label htmlFor="m-desc" className="block text-xs font-medium text-slate-700">Deskripsi Pekerjaan</label>
                <textarea id="m-desc" name="description" required minLength={5} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreate(false)} className="min-h-10 cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm">
                  Batal
                </button>
                <button type="submit" className="min-h-10 cursor-pointer rounded-lg bg-[#006B3F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#005230]">
                  Simpan Jadwal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
