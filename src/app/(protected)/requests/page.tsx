import { redirect } from "next/navigation";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { RequestsClient } from "@/components/requests/requests-client";

export default async function RequestsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "AUDITOR") redirect("/reports");

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Pusat Persetujuan Berjenjang &amp; Laporan Kerusakan
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Alur ketat 3 tahap: Pengajuan (Staf/Admin) &rarr; Persetujuan Kepala Bagian &rarr;
          Eksekusi Admin Aset, seluruhnya tercatat di log audit.
        </p>
      </div>
      <RequestsClient userId={user.id} userRole={user.role} />
    </div>
  );
}
