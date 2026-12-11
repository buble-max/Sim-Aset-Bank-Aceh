import Link from "next/link";
import { ArrowRight, Package, QrCode, ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { SurfaceCard } from "@/components/ui/primitives";

export default async function DashboardPlaceholderPage() {
  const user = await getCurrentUser();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Dasbor Manajemen Aset</h1>
        <p className="mt-1 text-sm text-slate-600">
          Selamat datang, {user?.name}. Gunakan menu di samping untuk mengelola aset, pemantauan QR,
          dan data master.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <SurfaceCard className="p-5">
          <Package className="h-5 w-5 text-[#006B3F]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Daftar &amp; Pencatatan Aset</h2>
          <p className="mt-1 text-xs text-slate-600">
            Kelola inventaris aset, cetak stiker QR code, dan pantau penyusutan garis lurus.
          </p>
          <Link
            href="/assets"
            className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#006B3F] hover:underline"
          >
            <span>Buka Daftar Aset</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </SurfaceCard>

        <SurfaceCard className="p-5">
          <QrCode className="h-5 w-5 text-[#A16207]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Pemindai QR Aset</h2>
          <p className="mt-1 text-xs text-slate-600">
            Pindai stiker QR langsung dari kamera browser atau cari manual memakai kode aset.
          </p>
          <Link
            href="/scan"
            className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#006B3F] hover:underline"
          >
            <span>Buka Pemindai QR</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </SurfaceCard>

        <SurfaceCard className="p-5">
          <ShieldCheck className="h-5 w-5 text-[#006B3F]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Data Master &amp; Kepatuhan</h2>
          <p className="mt-1 text-xs text-slate-600">
            Kelola unit kerja, lokasi, kategori penyusutan, serta akun Staf Unit sesuai SoD.
          </p>
          {user?.role === "ADMIN_ASET" ? (
            <Link
              href="/master"
              className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#006B3F] hover:underline"
            >
              <span>Buka Data Master</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <span className="mt-4 inline-block text-xs text-slate-500">Khusus Admin Aset</span>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
