import Link from "next/link";
import { ArrowLeft, Building2 } from "lucide-react";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { QrCameraScanner } from "@/components/scan/qr-camera-scanner";

export const dynamic = "force-dynamic";

export default async function ScanPage() {
  const user = await getCurrentUser();

  return (
    <main className="min-h-dvh bg-slate-50 pb-10">
      <header className="bg-[#003D23] px-4 py-4 text-white">
        <div className="mx-auto flex max-w-lg items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-amber-300" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                PT Bank Aceh Syariah
              </p>
              <p className="text-sm font-bold leading-tight">Pemindai QR Aset</p>
            </div>
          </div>
          <Link
            href={user ? "/" : "/login"}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-900/60 px-3 text-xs font-medium text-emerald-100"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{user ? "Dasbor" : "Masuk"}</span>
          </Link>
        </div>
      </header>

      <div className="mx-auto mt-5 max-w-lg px-4">
        <QrCameraScanner isAuthenticated={Boolean(user)} />
      </div>
    </main>
  );
}
