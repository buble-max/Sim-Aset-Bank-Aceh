import { redirect } from "next/navigation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { AuditLogsClient } from "@/components/audit/audit-logs-client";

export default async function AuditLogsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canPerform(user.role, "AUDIT_VIEW")) {
    redirect("/");
  }

  return (
    <PageContainer>
      <PageHeader
        title="Log Audit Sistem (Append-Only)"
        description="Catatan seluruh perubahan penting bersifat hanya-baca dan dilindungi trigger PostgreSQL terhadap UPDATE, DELETE, dan TRUNCATE."
      />
      <AuditLogsClient />
    </PageContainer>
  );
}
