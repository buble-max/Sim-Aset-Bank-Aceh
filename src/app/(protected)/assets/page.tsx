import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { AssetsClient } from "@/components/assets/assets-client";

export default async function AssetsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const isGlobal =
    user.role === "ADMIN_ASET" ||
    user.role === "KEPALA_BAGIAN" ||
    user.role === "AUDITOR";

  return (
    <PageContainer>
      <PageHeader
        title="Daftar & Pencatatan Aset"
        description={
          !isGlobal
            ? `Menampilkan aset pada cakupan unit ${user.unitName} (${user.unitCode}).`
            : "Inventaris aset terintegrasi PT Bank Aceh Syariah lengkap dengan nilai buku garis lurus dan stiker QR."
        }
      />
      <AssetsClient userRole={user.role} />
    </PageContainer>
  );
}
