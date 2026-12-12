"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Package,
  TrendingDown,
  Wallet,
  Wrench,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { formatDateId, formatRupiah } from "@/lib/utils";

interface DashboardData {
  kpis: {
    totalActiveAssets: number;
    totalAcquisitionCost: number;
    totalNetBookValue: number;
    damagedOrInRepairCount: number;
    pendingApprovalCount: number;
    readyToExecuteCount: number;
    openDamageReportsCount: number;
  };
  conditionDistribution: Array<{ name: string; code: string; value: number }>;
  categoryDistribution: Array<{ name: string; count: number; netBookValue: number }>;
  pendingRequests: Array<{
    id: string;
    requestNumber: string;
    type: string;
    status: string;
    createdAt: string;
    asset: { assetCode: string; name: string };
    requestedBy: { name: string };
  }>;
  upcomingMaintenance: Array<{
    id: string;
    type: string;
    status: string;
    scheduledDate: string;
    description: string;
    asset: { assetCode: string; name: string };
  }>;
}

const CONDITION_COLORS: Record<string, string> = {
  BAIK: "#047857",
  RUSAK_RINGAN: "#B45309",
  RUSAK_BERAT: "#B91C1C",
};

export function DashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void fetch("/api/dashboard")
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <SurfaceCard key={i} className="h-28 animate-pulse bg-slate-100 p-5">
            <span className="sr-only">Memuat...</span>
          </SurfaceCard>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SurfaceCard className="min-w-0 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Total Aset Aktif</span>
            <Package className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {data.kpis.totalActiveAssets}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Perolehan: <span className="font-mono">{formatRupiah(data.kpis.totalAcquisitionCost)}</span>
          </p>
        </SurfaceCard>

        <SurfaceCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Total Nilai Buku</span>
            <Wallet className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-[#006B3F]">
            {formatRupiah(data.kpis.totalNetBookValue)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
            <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Metode garis lurus (aset aktif)</span>
          </p>
        </SurfaceCard>

        <SurfaceCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Aset Rusak / Perbaikan</span>
            <AlertTriangle className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-800">
            {data.kpis.damagedOrInRepairCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Laporan kerusakan baru: <span className="font-mono font-semibold">{data.kpis.openDamageReportsCount}</span>
          </p>
        </SurfaceCard>

        <SurfaceCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Antrean Persetujuan</span>
            <ClipboardCheck className="h-4 w-4 text-[#A16207]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {data.kpis.pendingApprovalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Siap dieksekusi Admin: <span className="font-mono font-semibold">{data.kpis.readyToExecuteCount}</span>
          </p>
        </SurfaceCard>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SurfaceCard className="min-w-0 p-5">
          <h2 className="text-base font-semibold text-slate-900">Distribusi Kondisi Aset Aktif</h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.conditionDistribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={84}
                  paddingAngle={2}
                >
                  {data.conditionDistribution.map((entry) => (
                    <Cell key={entry.code} fill={CONDITION_COLORS[entry.code] ?? "#006B3F"} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </SurfaceCard>

        <SurfaceCard className="min-w-0 p-5">
          <h2 className="text-base font-semibold text-slate-900">Jumlah Aset per Kategori</h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.categoryDistribution} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Jumlah Aset" fill="#006B3F" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SurfaceCard>
      </div>

      {/* Lists */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SurfaceCard className="min-w-0 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Pengajuan Aktif Terbaru</h2>
            <Link href="/requests" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#006B3F] hover:underline">
              <span>Lihat Semua</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
          {data.pendingRequests.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">Tidak ada pengajuan yang menunggu.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 text-xs">
              {data.pendingRequests.map((r) => (
                <li key={r.id} className="flex flex-col items-start gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="min-w-0 max-w-full">
                    <p className="truncate font-mono font-semibold text-slate-900">
                      {r.requestNumber} &middot; {r.type}
                    </p>
                    <p className="truncate text-slate-600">
                      {r.asset.assetCode} — {r.asset.name}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <StatusBadge status={r.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>

        <SurfaceCard className="min-w-0 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Jadwal Pemeliharaan Mendatang</h2>
            <Link href="/maintenance" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#006B3F] hover:underline">
              <span>Lihat Semua</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
          {data.upcomingMaintenance.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">Belum ada jadwal pemeliharaan mendatang.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 text-xs">
              {data.upcomingMaintenance.map((m) => (
                <li key={m.id} className="flex flex-col items-start gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="min-w-0 max-w-full">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                      <Wrench className="h-3.5 w-3.5 shrink-0 text-[#006B3F]" aria-hidden="true" />
                      <span className="font-mono">{m.asset.assetCode}</span>
                      <span>({formatDateId(m.scheduledDate)})</span>
                    </p>
                    <p className="truncate text-slate-600">{m.description}</p>
                  </div>
                  <div className="shrink-0">
                    <StatusBadge status={m.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
