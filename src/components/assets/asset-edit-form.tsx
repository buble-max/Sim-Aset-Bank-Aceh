"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ShieldCheck } from "lucide-react";
import { SurfaceCard } from "@/components/ui/primitives";

interface EditableAsset {
  id: string;
  name: string;
  brand: string;
  model: string;
  serialNumber: string;
  specifications: string;
  acquisitionDate: string;
  acquisitionCost: number;
  usefulLifeYears: number;
  residualValue: number;
  notes: string;
}

export function AssetEditForm({ asset }: { asset: EditableAsset }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const fd = new FormData(e.currentTarget);
    try {
      const res = await fetch(`/api/assets/${asset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(fd.get("name") ?? ""),
          brand: String(fd.get("brand") ?? ""),
          model: String(fd.get("model") ?? "") || null,
          serialNumber: String(fd.get("serialNumber") ?? "") || null,
          specifications: String(fd.get("specifications") ?? "") || null,
          acquisitionDate: String(fd.get("acquisitionDate") ?? ""),
          acquisitionCost: Number(fd.get("acquisitionCost") ?? 0),
          usefulLifeYears: Number(fd.get("usefulLifeYears") ?? 1),
          residualValue: Number(fd.get("residualValue") ?? 0),
          notes: String(fd.get("notes") ?? "") || null,
          auditNotes: String(fd.get("auditNotes") ?? "") || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        changedFields?: string[];
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui data aset.");
        return;
      }
      setNotice(
        data.changedFields?.length
          ? `Perubahan disimpan & tercatat di audit log (${data.changedFields.join(", ")}).`
          : "Tidak ada perubahan data."
      );
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <SurfaceCard className="p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Edit Data Aset (Tercatat Audit)</h2>
          <p className="mt-1 text-xs text-slate-600">
            Unit, lokasi, pemegang aset, kondisi, dan penghapusan dikunci — wajib melalui alur
            persetujuan Kepala Bagian / verifikasi kerusakan.
          </p>
        </div>
        <ShieldCheck className="h-5 w-5 shrink-0 text-[#006B3F]" aria-hidden="true" />
      </div>

      {error && (
        <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 grid gap-3.5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="e-name" className="block text-xs font-medium text-slate-700">Nama Aset</label>
          <input id="e-name" name="name" defaultValue={asset.name} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="e-brand" className="block text-xs font-medium text-slate-700">Merek</label>
          <input id="e-brand" name="brand" defaultValue={asset.brand} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="e-model" className="block text-xs font-medium text-slate-700">Model</label>
          <input id="e-model" name="model" defaultValue={asset.model} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="e-date" className="block text-xs font-medium text-slate-700">Tanggal Perolehan</label>
          <input id="e-date" name="acquisitionDate" type="date" defaultValue={asset.acquisitionDate} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
        </div>
        <div>
          <label htmlFor="e-cost" className="block text-xs font-medium text-slate-700">Nilai Perolehan (Rp)</label>
          <input id="e-cost" name="acquisitionCost" type="number" min={0} defaultValue={asset.acquisitionCost} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
        </div>
        <div>
          <label htmlFor="e-life" className="block text-xs font-medium text-slate-700">Masa Manfaat (Tahun)</label>
          <input id="e-life" name="usefulLifeYears" type="number" min={1} max={50} defaultValue={asset.usefulLifeYears} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
        </div>
        <div>
          <label htmlFor="e-res" className="block text-xs font-medium text-slate-700">Nilai Residu (Rp)</label>
          <input id="e-res" name="residualValue" type="number" min={0} defaultValue={asset.residualValue} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="e-spec" className="block text-xs font-medium text-slate-700">Spesifikasi</label>
          <textarea id="e-spec" name="specifications" rows={2} defaultValue={asset.specifications} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="e-audit" className="block text-xs font-medium text-slate-700">Alasan Perubahan (dicatat di Log Audit)</label>
          <input id="e-audit" name="auditNotes" placeholder="Contoh: Koreksi nilai invoice / pembaruan spesifikasi" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-10 cursor-pointer rounded-lg bg-[#006B3F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#005230] disabled:opacity-60"
          >
            {saving ? "Menyimpan..." : "Simpan Perubahan"}
          </button>
        </div>
      </form>
    </SurfaceCard>
  );
}
