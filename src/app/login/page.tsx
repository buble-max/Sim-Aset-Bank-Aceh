import { redirect } from "next/navigation";
import { Building2, QrCode, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { LoginForm } from "@/components/auth/login-form";

function sanitizeNextPath(raw: string | undefined): string {
  if (!raw) return "/";
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) {
    return raw;
  }
  return "/";
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);

  if (user) {
    redirect(nextPath);
  }

  const showDemoHint = process.env.NODE_ENV !== "production";

  return (
    <main className="flex min-h-dvh flex-col bg-slate-50 lg:flex-row">
      {/* Left institutional branding panel */}
      <section className="relative flex flex-col justify-between bg-[#003D23] px-8 py-10 text-white lg:w-[44%] lg:px-12 lg:py-14">
        <div>
          <div className="inline-flex items-center gap-2.5 rounded-full border border-emerald-400/30 bg-emerald-900/50 px-3.5 py-1.5 text-xs font-medium text-emerald-100">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>PT Bank Aceh Syariah</span>
          </div>
          <h1 className="mt-6 text-2xl font-bold tracking-tight text-white lg:text-3xl">
            Sistem Informasi Manajemen Aset Terintegrasi
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-emerald-100/90">
            Platform terpusat untuk pencatatan aset, pemantauan kondisi &amp; QR code, persetujuan
            berjenjang, penyusutan garis lurus, serta pelaporan siap audit.
          </p>
        </div>

        <div className="mt-8 space-y-3 border-t border-emerald-700/60 pt-6 text-xs text-emerald-100/85">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>Pemisahan tugas ketat (Segregation of Duties) &amp; Audit Trail Append-Only</span>
          </div>
          <div className="flex items-center gap-2.5">
            <QrCode className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>Pelabelan &amp; verifikasi QR code langsung dari perangkat mobile</span>
          </div>
        </div>
      </section>

      {/* Right login card */}
      <section className="flex flex-1 items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="rounded-xl border border-slate-200 bg-white p-7 shadow-sm sm:p-8">
            <div className="h-1 w-14 rounded-full bg-[#A16207]" aria-hidden="true" />
            <h2 className="mt-4 text-xl font-bold text-slate-900">Masuk ke Akun Anda</h2>
            <p className="mt-1 text-sm text-slate-600">
              Gunakan NIP atau alamat email internal yang terdaftar.
            </p>

            <div className="mt-6">
              <LoginForm nextPath={nextPath} showDemoHint={showDemoHint} />
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between text-xs text-slate-500">
            <span>Akses terbatas internal PT Bank Aceh Syariah</span>
            <Link
              href="/scan"
              className="font-medium text-[#006B3F] underline-offset-4 hover:underline"
            >
              Buka Pemindai QR
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
