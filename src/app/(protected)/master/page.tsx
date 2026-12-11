import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { MasterManagementClient } from "@/components/master/master-client";

export default async function MasterPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canPerform(user.role, "MASTER_MANAGE")) {
    redirect("/");
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Manajemen Data Master</h1>
        <p className="mt-1 text-sm text-slate-600">
          Pengelolaan unit kerja/cabang, lokasi ruangan, kategori penyusutan, serta akun Staf Unit.
        </p>
      </div>
      <MasterManagementClient />
    </div>
  );
}
