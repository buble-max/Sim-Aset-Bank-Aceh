import { headers } from "next/headers";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  ImageOff,
  Lock,
  QrCode,
  ShieldCheck,
} from "lucide-react";
import { resolveAssetScan } from "@/application/scan/scan-service";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { getClientIp } from "@/infrastructure/security/client-ip";
import { consumeRateLimit } from "@/infrastructure/security/rate-limit";
import { StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { formatRupiah } from "@/lib/utils";

const PUBLIC_SCAN_LIMIT = 30;
const PUBLIC_SCAN_WINDOW_MS = 60 * 1000;

export const dynamic = "force-dynamic";

export default async function ScanAssetPage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = await params;
  const user = await getCurrentUser();

  if (!user) {
    const reqHeaders = await headers();
    const env = getEnv();
    const clientIp = getClientIp(reqHeaders, env.TRUST_PROXY);
    const rate = consumeRateLimit(
      "public_scan",
      clientIp,
      PUBLIC_SCAN_LIMIT,
      PUBLIC_SCAN_WINDOW_MS
    );
    if (!rate.allowed) {
      return (
        <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
          <SurfaceCard className="w-full max-w-md p-6 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-amber-700" aria-hidden="true" />
            <h1 className="mt-3 text-lg font-bold text-slate-900">Batas Permintaan Tercapai</h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Terlalu banyak permintaan pemindaian dari perangkat Anda. Coba lagi dalam{" "}
              {rate.retryAfterSeconds} detik.
            </p>
          </SurfaceCard>
        </main>
      );
    }
  }

  const result = await resolveAssetScan(prisma, qrToken, user);

  if (!result.found) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
        <SurfaceCard className="w-full max-w-md p-6 text-center">
          <QrCode className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">Data Aset Tidak Ditemukan</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Kode QR tidak dikenali atau sudah tidak berlaku.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/scan"
              className="inline-flex min-h-11 items-center rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
            >
              Pindai Ulang
            </Link>
          </div>
        </SurfaceCard>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-slate-50 pb-10">
      <header className="bg-[#003D23] px-4 py-4 text-white">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Building2 className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                PT Bank Aceh Syariah
              </p>
              <p className="truncate text-sm font-bold leading-tight">Verifikasi QR Aset</p>
            </div>
          </div>
          <Link
            href="/scan"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-900/60 px-3 text-xs font-medium text-emerald-100 sm:min-h-10"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span>Pindai Lain</span>
          </Link>
        </div>
      </header>

      <div className="mx-auto mt-5 max-w-lg space-y-4 px-4">
        {/* 5 Whitelisted Core Fields + Public Asset Photo (Safe for Public & Authenticated) */}
        <SurfaceCard className="overflow-hidden">
          {result.asset.hasPhoto && result.asset.photoUrl ? (
            <div className="border-b border-slate-200 bg-slate-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={result.asset.photoUrl}
                alt={`Foto aset ${result.asset.name}`}
                className="h-56 w-full object-cover"
              />
            </div>
          ) : (
            <div
              data-testid="asset-photo-placeholder"
              className="flex h-40 flex-col items-center justify-center gap-2 border-b border-slate-200 bg-slate-100 px-4 text-center text-slate-500"
            >
              <ImageOff className="h-8 w-8 text-slate-400" aria-hidden="true" />
              <p className="text-xs font-medium">Foto aset belum tersedia</p>
            </div>
          )}

          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded bg-emerald-50 px-2.5 py-1 font-mono text-xs font-bold text-[#006B3F]">
                {result.asset.assetCode}
              </span>
              <span className="text-xs font-medium text-slate-600">{result.asset.categoryName}</span>
            </div>

            <h1 className="mt-3 text-xl font-bold text-slate-900">{result.asset.name}</h1>

            <div className="mt-4 flex flex-wrap gap-2">
              <StatusBadge status={result.asset.condition} />
              <StatusBadge status={result.asset.status} />
            </div>
          </div>
        </SurfaceCard>

        {result.mode === "public" && (
          <SurfaceCard className="p-5">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#A16207]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Informasi Lanjutan Dilindungi
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Demi keamanan data perbankan, informasi pemegang aset, unit/lokasi, nilai buku,
                  serta riwayat mutasi hanya ditampilkan bagi pegawai yang sudah masuk.
                </p>
                <Link
                  href={`/login?next=${encodeURIComponent(`/scan/${qrToken}`)}`}
                  className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
                >
                  <span>Masuk untuk Detail Penuh</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </SurfaceCard>
        )}

        {result.mode === "public_restricted" && (
          <SurfaceCard className="p-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#A16207]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Aset Berada di Unit/Cabang Lain</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Akun Anda hanya dapat melihat detail lengkap aset pada cakupan unit/cabang kerja
                  Anda sendiri.
                </p>
                <Link
                  href="/assets"
                  className="mt-3 inline-flex text-xs font-semibold text-[#006B3F] hover:underline"
                >
                  Kembali ke Daftar Aset Anda
                </Link>
              </div>
            </div>
          </SurfaceCard>
        )}

        {result.mode === "authenticated" && (
          <>
            <SurfaceCard className="p-5">
              <h2 className="text-sm font-semibold text-slate-900">Detail Internal &amp; Lokasi</h2>
              <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Unit Kerja</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {result.asset.unit.code} — {result.asset.unit.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Lokasi Ruangan</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {result.asset.location.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Pemegang Aset / PIC</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{result.asset.holderName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Merek / Model</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {result.asset.brand} {result.asset.model ?? ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Nilai Perolehan</dt>
                  <dd className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                    {formatRupiah(result.asset.acquisitionCost)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Nilai Buku Saat Ini</dt>
                  <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[#006B3F]">
                    {formatRupiah(result.asset.depreciation.netBookValue)}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <Link
                  href={`/assets/${result.asset.id}`}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
                >
                  <span>Buka Detail Lengkap</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </SurfaceCard>
          </>
        )}
      </div>
    </main>
  );
}
