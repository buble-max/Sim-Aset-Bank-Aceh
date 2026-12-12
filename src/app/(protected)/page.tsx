import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <PageContainer>
      <PageHeader
        title="Dasbor Manajemen Aset"
        description={
          user.role === "STAF_UNIT"
            ? `Ringkasan aset dan aktivitas pada cakupan unit ${user.unitName} (${user.unitCode}).`
            : "Ringkasan terintegrasi aset PT Bank Aceh Syariah, nilai buku garis lurus, dan status persetujuan."
        }
      />
      <DashboardClient />
    </PageContainer>
  );
}
