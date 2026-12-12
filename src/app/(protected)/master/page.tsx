import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { MasterManagementClient } from "@/components/master/master-client";

export default async function MasterPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canPerform(user.role, "MASTER_MANAGE") && !canPerform(user.role, "USER_MANAGE_BRANCH")) {
    redirect("/");
  }

  const isBranchAdmin = user.role === "ADMIN_CABANG";

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {isBranchAdmin ? "Manajemen Pengguna Cabang & KCP" : "Manajemen Data Master & Pengguna"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {isBranchAdmin
            ? `Pengelolaan akun Kepala Cabang, Kepala KCP, dan Staf KCP pada cakupan ${user.unitName} (${user.unitCode}).`
            : "Pengelolaan unit kerja/cabang/KCP, lokasi ruangan, kategori penyusutan, akun pengguna, dan aktivasi pejabat cabang."}
        </p>
      </div>
      <MasterManagementClient userRole={user.role} actorId={user.id} />
    </div>
  );
}
