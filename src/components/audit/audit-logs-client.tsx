"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react";
import { SurfaceCard } from "@/components/ui/primitives";

interface AuditItem {
  id: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  notes: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export function AuditLogsClient() {
  const [logs, setLogs] = useState<AuditItem[]>([]);
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (action) p.set("action", action);
      if (entityType) p.set("entityType", entityType);
      const res = await fetch(`/api/audit-logs?${p.toString()}`);
      const d = await res.json();
      setLogs(d.logs ?? []);
      setTotal(d.total ?? 0);
      setTotalPages(d.totalPages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [action, entityType, page]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <SurfaceCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <select
              aria-label="Filter aksi"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Semua Aksi</option>
              {[
                "ASSET_CREATED",
                "ASSET_UPDATED",
                "DAMAGE_REPORTED",
                "DAMAGE_VERIFIED",
                "REQUEST_SUBMITTED",
                "REQUEST_APPROVED",
                "REQUEST_REJECTED",
                "REQUEST_CANCELLED",
                "REQUEST_EXECUTED",
                "MAINTENANCE_SCHEDULED",
                "MAINTENANCE_COMPLETED",
                "REPORT_EXPORTED",
                "USER_CREATED",
                "USER_ROLE_CHANGED",
                "USER_DEACTIVATED",
                "USER_LOGIN",
                "USER_LOGOUT",
              ].map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>

            <select
              aria-label="Filter entitas"
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Semua Entitas</option>
              {["ASSET", "ASSET_REQUEST", "DAMAGE_REPORT", "MAINTENANCE_RECORD", "REPORT", "USER", "UNIT"].map(
                (t) => (
                  <option key={t} value={t}>{t}</option>
                )
              )}
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#006B3F]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Total {total} entri (Append-Only)</span>
          </div>
        </div>
      </SurfaceCard>

      <SurfaceCard className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Waktu (UTC)</th>
              <th className="px-4 py-3">Pelaku</th>
              <th className="px-4 py-3">Aksi</th>
              <th className="px-4 py-3">Ringkasan &amp; Catatan</th>
              <th className="px-4 py-3 text-right">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">Memuat log audit...</td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">Tidak ada entri audit.</td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-600">
                    {log.createdAt.slice(0, 19).replace("T", " ")}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-800">{log.actorLabel}</td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <p>{log.summary}</p>
                    {log.notes && <p className="mt-0.5 text-slate-500">Catatan: {log.notes}</p>}
                    {expandedId === log.id && log.metadata && (
                      <pre className="mt-2 max-w-xl overflow-x-auto rounded bg-slate-900 p-3 font-mono text-[11px] text-emerald-200">
                        {JSON.stringify(log.metadata, null, 2)}
                      </pre>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {log.metadata ? (
                      <button
                        type="button"
                        onClick={() => setExpandedId(expandedId === log.id ? null : log.id)}
                        className="cursor-pointer rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {expandedId === log.id ? "Tutup" : "Metadata"}
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
          <span>
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 px-2.5 py-1 disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 px-2.5 py-1 disabled:opacity-50"
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </SurfaceCard>
    </div>
  );
}
