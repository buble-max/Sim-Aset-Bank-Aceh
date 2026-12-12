import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: string }) {
  const upper = status.toUpperCase();
  const isSuccess = ["BAIK", "AKTIF", "DISETUJUI", "DIEKSEKUSI", "SELESAI"].includes(upper);
  const isWarning = [
    "RUSAK_RINGAN",
    "MENUNGGU_PERSETUJUAN",
    "MENUNGGU_PERSETUJUAN_TAHAP_1",
    "MENUNGGU_PERSETUJUAN_TAHAP_2",
    "MENUNGGU_AKTIVASI",
    "DALAM_PERBAIKAN",
    "DALAM_PROSES",
    "DIJADWALKAN",
    "DILAPORKAN",
    "DITINDAKLANJUTI",
  ].includes(upper);
  const isDanger = ["RUSAK_BERAT", "DITOLAK", "DIHAPUSKAN", "DIBATALKAN", "NONAKTIF"].includes(upper);

  const label = upper.replace(/_/g, " ");

  if (isSuccess) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (isWarning) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
        {upper.includes("RUSAK") || upper === "DILAPORKAN" ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{label}</span>
      </span>
    );
  }
  if (isDanger) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
      {label}
    </span>
  );
}

export function RoleBadge({ role }: { role: string }) {
  const labels: Record<string, string> = {
    ADMIN_ASET: "Admin Aset Pusat",
    ADMIN_CABANG: "Admin Cabang",
    KEPALA_BAGIAN: "Kepala Bagian",
    KEPALA_CABANG: "Kepala Cabang",
    KEPALA_KCP: "Kepala KCP",
    KASIE_UMUM: "Kasie Umum",
    KASIE_OPERASIONAL: "Kasie Operasional",
    STAF_UNIT: "Staf Unit",
    STAF_KCP: "Staf KCP",
    AUDITOR: "Auditor Internal",
  };
  return (
    <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-[#006B3F]">
      {labels[role] ?? role}
    </span>
  );
}

export function SurfaceCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-xl border border-slate-200 bg-white shadow-xs", className)}>
      {children}
    </div>
  );
}
