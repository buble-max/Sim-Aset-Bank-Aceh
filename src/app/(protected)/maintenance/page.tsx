import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { MaintenanceClient } from "@/components/maintenance/maintenance-client";

export default async function MaintenancePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Jadwal &amp; Riwayat Pemeliharaan</h1>
        <p className="mt-1 text-sm text-slate-600">
          Pemeliharaan preventif (terjadwal) dikelola langsung oleh Admin Aset; perbaikan kerusakan
          hanya dibuat otomatis setelah pengajuan disetujui Kepala Bagian dan dieksekusi.
        </p>
      </div>
      <MaintenanceClient userRole={user.role} />
    </div>
  );
}
