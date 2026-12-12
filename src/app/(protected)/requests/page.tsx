import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { RequestsClient } from "@/components/requests/requests-client";

export default async function RequestsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "AUDITOR") redirect("/reports");

  return (
    <PageContainer>
      <PageHeader
        title="Pusat Persetujuan Berjenjang & Laporan Kerusakan"
        description="Alur persetujuan berjenjang: KCP (Staf KCP → Kepala KCP → Kasie Umum Cabang → Admin Cabang), Cabang/Pusat Perbaikan & Pemeliharaan (Kasie Umum/Operasional), serta Mutasi & Penghapusan (Kepala Cabang/Kepala Bagian)."
      />
      <RequestsClient userId={user.id} userRole={user.role} />
    </PageContainer>
  );
}
