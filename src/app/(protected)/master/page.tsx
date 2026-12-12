import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { MasterManagementClient } from "@/components/master/master-client";

export default async function MasterPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canPerform(user.role, "MASTER_MANAGE") && !canPerform(user.role, "USER_MANAGE_BRANCH")) {
    redirect("/");
  }

  const isBranchAdmin = user.role === "ADMIN_CABANG";

  return (
    <PageContainer>
      <PageHeader
        title={isBranchAdmin ? "Manajemen Pengguna Cabang & KCP" : "Manajemen Data Master & Pengguna"}
        description={
          isBranchAdmin
            ? `Pengelolaan akun Kepala Cabang, Kepala KCP, dan Staf KCP pada cakupan ${user.unitName} (${user.unitCode}).`
            : "Pengelolaan unit kerja/cabang/KCP, lokasi ruangan, kategori penyusutan, akun pengguna, dan aktivasi pejabat cabang."
        }
      />
      <MasterManagementClient userRole={user.role} actorId={user.id} />
    </PageContainer>
  );
}
