import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { ReportsClient } from "@/components/reports/reports-client";

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const canExport = canPerform(user.role, "REPORT_EXPORT");

  return (
    <PageContainer>
      <PageHeader
        title="Pusat Pelaporan & Penyusutan Aset"
        description="4 laporan terintegrasi dengan rollup unit induk/cabang, perhitungan penyusutan metode garis lurus, serta ekspor PDF dan Excel yang tercatat di log audit."
      />
      <ReportsClient canExport={canExport} userRole={user.role} />
    </PageContainer>
  );
}
