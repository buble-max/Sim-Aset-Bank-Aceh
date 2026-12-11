"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ClipboardCheck,
  Play,
  Plus,
  X,
} from "lucide-react";
import type { DomainUserRole } from "@/domain/rbac";
import { StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { cn, formatDateId } from "@/lib/utils";

type TabKey = "mine" | "pending_review" | "ready_execute" | "damage" | "history";

interface RequestItem {
  id: string;
  requestNumber: string;
  type: "MUTASI" | "PERBAIKAN" | "PENGHAPUSAN";
  status: string;
  reason: string;
  reviewNotes: string | null;
  executionNotes: string | null;
  createdAt: string;
  asset: { id: string; assetCode: string; name: string; unit: { code: string } };
  requestedBy: { id: string; name: string; nip: string; role: string };
  reviewedBy?: { name: string } | null;
  executedBy?: { name: string } | null;
  toUnit?: { code: string; name: string } | null;
  toHolder?: string | null;
}

interface DamageItem {
  id: string;
  severity: "RUSAK_RINGAN" | "RUSAK_BERAT";
  description: string;
  status: string;
  verificationNotes: string | null;
  createdAt: string;
  asset: { id: string; assetCode: string; name: string; condition: string; unit: { code: string } };
  reportedBy: { name: string; nip: string };
  linkedRequest?: { requestNumber: string; type: string; status: string } | null;
}

interface LookupAsset {
  id: string;
  assetCode: string;
  name: string;
  status: string;
}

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

export function RequestsClient({
  userId,
  userRole,
}: {
  userId: string;
  userRole: DomainUserRole;
}) {
  const defaultTab: TabKey =
    userRole === "KEPALA_BAGIAN"
      ? "pending_review"
      : userRole === "ADMIN_ASET"
        ? "ready_execute"
        : "mine";

  const [tab, setTab] = useState<TabKey>(defaultTab);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [damages, setDamages] = useState<DamageItem[]>([]);
  const [assets, setAssets] = useState<LookupAsset[]>([]);
  const [units, setUnits] = useState<LookupUnit[]>([]);
  const [locations, setLocations] = useState<LookupLocation[]>([]);

  const [showNewRequest, setShowNewRequest] = useState(false);
  const [showNewDamage, setShowNewDamage] = useState(false);
  const [reqType, setReqType] = useState<"MUTASI" | "PERBAIKAN" | "PENGHAPUSAN">("MUTASI");
  const [toUnitId, setToUnitId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rRes, dRes, aRes, lRes] = await Promise.all([
        fetch("/api/requests"),
        fetch("/api/damage-reports"),
        fetch("/api/assets"),
        fetch("/api/lookups"),
      ]);
      const [rData, dData, aData, lData] = await Promise.all([
        rRes.json(),
        dRes.json(),
        aRes.json(),
        lRes.json(),
      ]);
      setRequests(rData.requests ?? []);
      setDamages(dData.reports ?? []);
      setAssets((aData.assets ?? []).filter((a: LookupAsset) => a.status !== "DIHAPUSKAN"));
      setUnits(lData.units ?? []);
      setLocations(lData.locations ?? []);
      if (!toUnitId && lData.units?.[0]?.id) setToUnitId(lData.units[0].id);
    } catch {
      setError("Gagal memuat data pengajuan.");
    } finally {
      setLoading(false);
    }
  }, [toUnitId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function postAction(url: string, payload: Record<string, unknown>, successMsg: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Aksi ditolak oleh server.");
      return false;
    }
    setNotice(successMsg);
    await loadAll();
    return true;
  }

  async function handleSubmitRequest(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const ok = await postAction(
      "/api/requests",
      {
        type: reqType,
        assetId: String(fd.get("assetId") ?? ""),
        reason: String(fd.get("reason") ?? ""),
        ...(reqType === "MUTASI"
          ? {
              toUnitId: String(fd.get("toUnitId") ?? ""),
              toLocationId: String(fd.get("toLocationId") ?? ""),
              toHolder: String(fd.get("toHolder") ?? ""),
            }
          : {}),
      },
      "Pengajuan berhasil dikirim ke Kepala Bagian untuk persetujuan."
    );
    if (ok) {
      form.reset();
      setShowNewRequest(false);
    }
  }

  async function handleSubmitDamage(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const ok = await postAction(
      "/api/damage-reports",
      {
        assetId: String(fd.get("assetId") ?? ""),
        severity: String(fd.get("severity") ?? "RUSAK_RINGAN"),
        description: String(fd.get("description") ?? ""),
      },
      "Laporan kerusakan dicatat (menunggu verifikasi fisik Admin Aset)."
    );
    if (ok) {
      form.reset();
      setShowNewDamage(false);
    }
  }

  const canSubmit = userRole === "STAF_UNIT" || userRole === "ADMIN_ASET";
  const canReview = userRole === "KEPALA_BAGIAN";
  const canExecute = userRole === "ADMIN_ASET";

  const filteredRequests = requests.filter((r) => {
    if (tab === "mine") return r.requestedBy.id === userId;
    if (tab === "pending_review") return r.status === "MENUNGGU_PERSETUJUAN";
    if (tab === "ready_execute") return r.status === "DISETUJUI";
    if (tab === "history") return ["DIEKSEKUSI", "DITOLAK", "DIBATALKAN"].includes(r.status);
    return false;
  });

  const tabs: { key: TabKey; label: string }[] = [
    ...(canSubmit ? [{ key: "mine" as const, label: "Pengajuan Saya" }] : []),
    {
      key: "pending_review",
      label: `Menunggu Persetujuan (${requests.filter((r) => r.status === "MENUNGGU_PERSETUJUAN").length})`,
    },
    {
      key: "ready_execute",
      label: `Siap Dieksekusi (${requests.filter((r) => r.status === "DISETUJUI").length})`,
    },
    {
      key: "damage",
      label: `Laporan Kerusakan (${damages.filter((d) => d.status === "DILAPORKAN").length})`,
    },
    { key: "history", label: "Riwayat Selesai" },
  ];

  const targetLocations = locations.filter((l) => l.unitId === toUnitId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setError(null);
                setNotice(null);
              }}
              className={cn(
                "min-h-10 cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm",
                tab === t.key
                  ? "bg-[#006B3F] text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canSubmit && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowNewDamage(true)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <span>Lapor Kerusakan</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNewRequest(true)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#006B3F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#005230]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Buat Pengajuan</span>
            </button>
          </div>
        )}
      </div>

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

      {loading ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">Memuat data...</SurfaceCard>
      ) : tab === "damage" ? (
        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Aset</th>
                <th className="px-4 py-3">Tingkat &amp; Deskripsi</th>
                <th className="px-4 py-3">Pelapor</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {damages.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Belum ada laporan kerusakan.
                  </td>
                </tr>
              ) : (
                damages.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-[#006B3F]">{d.asset.assetCode}</p>
                      <p className="font-medium text-slate-900">{d.asset.name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.severity} />
                      <p className="mt-1 text-xs text-slate-700">{d.description}</p>
                      {d.linkedRequest && (
                        <p className="mt-1 font-mono text-[11px] text-slate-500">
                          Tertaut: {d.linkedRequest.requestNumber} ({d.linkedRequest.status})
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{d.reportedBy.name}</p>
                      <p>{formatDateId(d.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {canExecute && d.status === "DILAPORKAN" ? (
                        <button
                          type="button"
                          onClick={() => {
                            const notes = window.prompt("Catatan hasil verifikasi fisik Admin Aset:");
                            if (!notes) return;
                            const createRepair = window.confirm(
                              "Sekaligus ajukan PERBAIKAN ke Kepala Bagian? (OK = Ya, Cancel = Hanya verifikasi kondisi)"
                            );
                            void postAction(
                              `/api/damage-reports/${d.id}/verify`,
                              {
                                verifiedCondition: d.severity,
                                verificationNotes: notes,
                                createFollowUpRequest: createRepair ? "PERBAIKAN" : null,
                              },
                              "Laporan kerusakan diverifikasi dan kondisi aset diperbarui."
                            );
                          }}
                          className="cursor-pointer rounded-lg bg-[#006B3F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#005230]"
                        >
                          Verifikasi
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
      ) : (
        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Nomor &amp; Tipe</th>
                <th className="px-4 py-3">Aset &amp; Alasan</th>
                <th className="px-4 py-3">Pengaju</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada pengajuan pada tab ini.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-slate-900">{r.requestNumber}</p>
                      <span className="text-xs font-medium text-[#006B3F]">{r.type}</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-slate-600">{r.asset.assetCode}</p>
                      <p className="font-medium text-slate-900">{r.asset.name}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{r.reason}</p>
                      {r.type === "MUTASI" && r.toUnit && (
                        <p className="mt-0.5 text-xs text-emerald-800">
                          Tujuan: {r.toUnit.code} ({r.toHolder})
                        </p>
                      )}
                      {r.reviewNotes && (
                        <p className="mt-0.5 text-xs text-amber-800">Catatan Kabag: {r.reviewNotes}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{r.requestedBy.name}</p>
                      <p>{formatDateId(r.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canReview && r.status === "MENUNGGU_PERSETUJUAN" && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const notes = window.prompt("Catatan persetujuan (opsional):") ?? "";
                                void postAction(
                                  `/api/requests/${r.id}/review`,
                                  { decision: "APPROVE", notes },
                                  `Pengajuan ${r.requestNumber} disetujui.`
                                );
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#006B3F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#005230]"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Setujui</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const notes = window.prompt("Alasan penolakan (wajib):");
                                if (!notes) return;
                                void postAction(
                                  `/api/requests/${r.id}/review`,
                                  { decision: "REJECT", notes },
                                  `Pengajuan ${r.requestNumber} ditolak.`
                                );
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Tolak</span>
                            </button>
                          </>
                        )}

                        {canExecute && r.status === "DISETUJUI" && (
                          <button
                            type="button"
                            onClick={() => {
                              const notes = window.prompt("Catatan eksekusi Admin Aset (opsional):") ?? "";
                              void postAction(
                                `/api/requests/${r.id}/execute`,
                                { notes },
                                `Pengajuan ${r.requestNumber} berhasil dieksekusi.`
                              );
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#006B3F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#005230]"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Eksekusi</span>
                          </button>
                        )}

                        {r.requestedBy.id === userId && r.status === "MENUNGGU_PERSETUJUAN" && (
                          <button
                            type="button"
                            onClick={() =>
                              void postAction(
                                `/api/requests/${r.id}/cancel`,
                                { notes: "Dibatalkan oleh pengaju" },
                                `Pengajuan ${r.requestNumber} dibatalkan.`
                              )
                            }
                            className="cursor-pointer rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Batalkan
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SurfaceCard>
      )}

      {/* Modal New Request */}
      {showNewRequest && canSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-[#006B3F]" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900">Buat Pengajuan Aset</h2>
              </div>
              <button type="button" onClick={() => setShowNewRequest(false)} className="cursor-pointer text-slate-500">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleSubmitRequest} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="req-type" className="block text-xs font-medium text-slate-700">Jenis Pengajuan</label>
                <select
                  id="req-type"
                  value={reqType}
                  onChange={(e) => setReqType(e.target.value as "MUTASI" | "PERBAIKAN" | "PENGHAPUSAN")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="MUTASI">Mutasi Aset Antarunit / Pemegang</option>
                  <option value="PERBAIKAN">Perbaikan Kerusakan Aset</option>
                  <option value="PENGHAPUSAN">Penghapusan Aset (Disposal)</option>
                </select>
              </div>
              <div>
                <label htmlFor="req-asset" className="block text-xs font-medium text-slate-700">Pilih Aset</label>
                <select id="req-asset" name="assetId" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.assetCode} — {a.name}</option>
                  ))}
                </select>
              </div>
              {reqType === "MUTASI" && (
                <>
                  <div>
                    <label htmlFor="req-unit" className="block text-xs font-medium text-slate-700">Unit Tujuan</label>
                    <select
                      id="req-unit"
                      name="toUnitId"
                      required
                      value={toUnitId}
                      onChange={(e) => setToUnitId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="req-loc" className="block text-xs font-medium text-slate-700">Lokasi Tujuan</label>
                    <select id="req-loc" name="toLocationId" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                      {targetLocations.map((l) => (
                        <option key={l.id} value={l.id}>{l.code} — {l.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="req-holder" className="block text-xs font-medium text-slate-700">Pemegang Aset Baru / PIC</label>
                    <input id="req-holder" name="toHolder" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </>
              )}
              <div>
                <label htmlFor="req-reason" className="block text-xs font-medium text-slate-700">Alasan Pengajuan</label>
                <textarea id="req-reason" name="reason" required minLength={5} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewRequest(false)} className="min-h-10 cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm">
                  Batal
                </button>
                <button type="submit" className="min-h-10 cursor-pointer rounded-lg bg-[#006B3F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#005230]">
                  Kirim ke Kepala Bagian
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal New Damage Report */}
      {showNewDamage && canSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">Laporkan Kerusakan Aset</h2>
              <button type="button" onClick={() => setShowNewDamage(false)} className="cursor-pointer text-slate-500">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleSubmitDamage} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="dmg-asset" className="block text-xs font-medium text-slate-700">Aset</label>
                <select id="dmg-asset" name="assetId" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.assetCode} — {a.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="dmg-sev" className="block text-xs font-medium text-slate-700">Tingkat Kerusakan</label>
                <select id="dmg-sev" name="severity" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  <option value="RUSAK_RINGAN">Rusak Ringan</option>
                  <option value="RUSAK_BERAT">Rusak Berat</option>
                </select>
              </div>
              <div>
                <label htmlFor="dmg-desc" className="block text-xs font-medium text-slate-700">Deskripsi Kerusakan</label>
                <textarea id="dmg-desc" name="description" required minLength={5} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewDamage(false)} className="min-h-10 cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm">
                  Batal
                </button>
                <button type="submit" className="min-h-10 cursor-pointer rounded-lg bg-[#A16207] px-5 py-2 text-sm font-semibold text-white">
                  Kirim Laporan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
