import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { MaintenanceClient } from "@/components/maintenance/maintenance-client";

export default async function MaintenancePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <PageContainer>
      <PageHeader
        title="Jadwal & Riwayat Pemeliharaan"
        description="Pemeliharaan preventif (terjadwal) dikelola langsung oleh Admin Aset; perbaikan kerusakan hanya dibuat otomatis setelah pengajuan disetujui Kepala Bagian dan dieksekusi."
      />
      <MaintenanceClient userRole={user.role} />
    </PageContainer>
  );
}
