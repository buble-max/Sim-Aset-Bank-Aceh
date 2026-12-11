import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { ReportsClient } from "@/components/reports/reports-client";

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const canExport = canPerform(user.role, "REPORT_EXPORT");

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Pusat Pelaporan &amp; Penyusutan Aset</h1>
        <p className="mt-1 text-sm text-slate-600">
          4 laporan terintegrasi dengan rollup unit induk/cabang, perhitungan penyusutan metode garis
          lurus, serta ekspor PDF dan Excel yang tercatat di log audit.
        </p>
      </div>
      <ReportsClient canExport={canExport} userRole={user.role} />
    </div>
  );
}
