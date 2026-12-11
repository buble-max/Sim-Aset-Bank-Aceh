import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { AssetsClient } from "@/components/assets/assets-client";

export default async function AssetsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Daftar &amp; Pencatatan Aset</h1>
        <p className="mt-1 text-sm text-slate-600">
          {user.role === "STAF_UNIT"
            ? `Menampilkan aset pada cakupan unit ${user.unitName} (${user.unitCode}).`
            : "Inventaris aset terintegrasi PT Bank Aceh Syariah lengkap dengan nilai buku garis lurus dan stiker QR."}
        </p>
      </div>
      <AssetsClient userRole={user.role} />
    </div>
  );
}
