import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Dasbor Manajemen Aset</h1>
        <p className="mt-1 text-sm text-slate-600">
          {user.role === "STAF_UNIT"
            ? `Ringkasan aset dan aktivitas pada cakupan unit ${user.unitName} (${user.unitCode}).`
            : "Ringkasan terintegrasi aset PT Bank Aceh Syariah, nilai buku garis lurus, dan status persetujuan."}
        </p>
      </div>
      <DashboardClient />
    </div>
  );
}
