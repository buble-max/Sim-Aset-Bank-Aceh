import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { AuditLogsClient } from "@/components/audit/audit-logs-client";

export default async function AuditLogsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canPerform(user.role, "AUDIT_VIEW")) {
    redirect("/");
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Log Audit Sistem (Append-Only)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Catatan seluruh perubahan penting bersifat hanya-baca dan dilindungi trigger PostgreSQL
          terhadap UPDATE, DELETE, dan TRUNCATE.
        </p>
      </div>
      <AuditLogsClient />
    </div>
  );
}
