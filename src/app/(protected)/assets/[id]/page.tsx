import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { getRequestScope } from "@/application/scope/branch-scope";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";
import { canPerform } from "@/domain/rbac";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { prisma } from "@/infrastructure/db/prisma";
import { buildQrScanUrl, generateQrDataUrl } from "@/infrastructure/qr/qr-service";
import { StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { AssetEditForm } from "@/components/assets/asset-edit-form";
import { AssetPhotoCard } from "@/components/assets/asset-photo-card";
import { formatDateId, formatRupiah } from "@/lib/utils";

export default async function AssetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const { filters } = await getRequestScope(prisma, user);
  const asset = await prisma.asset.findFirst({
    where: { id, ...filters.assets },
    include: {
      category: true,
      unit: true,
      location: true,
      mutations: {
        orderBy: { mutatedAt: "desc" },
        include: {
          fromUnit: { select: { code: true, name: true } },
          toUnit: { select: { code: true, name: true } },
          executedBy: { select: { name: true } },
        },
      },
      maintenanceRecords: {
        orderBy: { scheduledDate: "desc" },
        include: { handledBy: { select: { name: true } } },
      },
      damageReports: {
        orderBy: { createdAt: "desc" },
        include: { reportedBy: { select: { name: true } } },
      },
    },
  });

  if (!asset) notFound();

  const dep = calculateStraightLineDepreciation({
    acquisitionDate: asset.acquisitionDate,
    acquisitionCost: Number(asset.acquisitionCost),
    usefulLifeYears: asset.usefulLifeYears,
    residualValue: Number(asset.residualValue),
    disposedAt: asset.disposedAt,
  });

  const qrDataUrl = await generateQrDataUrl(asset.qrToken);
  const scanUrl = buildQrScanUrl(asset.qrToken);

  return (
    <PageContainer maxWidth="6xl">
      <PageHeader
        title={asset.name}
        eyebrow={
          <div>
            <Link
              href="/assets"
              className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-[#006B3F] hover:underline sm:min-h-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali ke Daftar Aset</span>
            </Link>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-xs font-semibold text-[#006B3F]">
                {asset.assetCode}
              </span>
              <StatusBadge status={asset.condition} />
              <StatusBadge status={asset.status} />
            </div>
          </div>
        }
        actions={
          <Link
            href={`/assets/print-qr?ids=${asset.id}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230] sm:min-h-10"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Cetak Stiker QR</span>
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Core Info + Depreciation */}
        <div className="space-y-6 lg:col-span-2">
          <SurfaceCard className="p-6">
            <h2 className="text-base font-semibold text-slate-900">Informasi &amp; Penempatan Aset</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">Kategori</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{asset.category.name}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Merek / Model</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {asset.brand} {asset.model ? `— ${asset.model}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Unit Kerja</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {asset.unit.code} — {asset.unit.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Lokasi Ruangan</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{asset.location.name}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Pemegang Aset / PIC</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{asset.holderName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Nomor Seri</dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800">{asset.serialNumber ?? "-"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Spesifikasi</dt>
                <dd className="mt-0.5 text-slate-700">{asset.specifications ?? "-"}</dd>
              </div>
            </dl>
          </SurfaceCard>

          <SurfaceCard className="p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Penyusutan Metode Garis Lurus (per {dep.effectiveAsOfDate})
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3.5">
                <p className="text-xs text-slate-500">Nilai Perolehan</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                  {formatRupiah(dep.acquisitionCost)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Tgl: {formatDateId(asset.acquisitionDate)}
                </p>
              </div>
              <div className="rounded-lg bg-amber-50/70 p-3.5">
                <p className="text-xs text-amber-800">Akumulasi Penyusutan</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-amber-900">
                  {formatRupiah(dep.accumulatedDepreciation)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-amber-800">
                  {dep.elapsedMonths} / {dep.totalMonths} bulan
                </p>
              </div>
              <div className="rounded-lg bg-emerald-50 p-3.5">
                <p className="text-xs text-[#006B3F]">Nilai Buku Saat Ini</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#006B3F]">
                  {formatRupiah(dep.netBookValue)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-emerald-800">
                  {formatRupiah(dep.annualDepreciation)} / tahun
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Konvensi: bulan penuh berbasis tanggal perolehan (anniversary-based), nilai residu{" "}
              <span className="font-mono">{formatRupiah(dep.residualValue)}</span>, sisa masa manfaat{" "}
              <span className="font-mono">{dep.remainingMonths} bulan</span>.
            </p>
          </SurfaceCard>

          {canPerform(user.role, "ASSET_EDIT_NON_MUTATION") && (
            <AssetEditForm
              asset={{
                id: asset.id,
                name: asset.name,
                brand: asset.brand,
                model: asset.model ?? "",
                serialNumber: asset.serialNumber ?? "",
                specifications: asset.specifications ?? "",
                acquisitionDate: asset.acquisitionDate.toISOString().slice(0, 10),
                acquisitionCost: Number(asset.acquisitionCost),
                usefulLifeYears: asset.usefulLifeYears,
                residualValue: Number(asset.residualValue),
                notes: asset.notes ?? "",
              }}
            />
          )}
        </div>

        {/* Right Column: Asset Photo, QR Label & History Summaries */}
        <div className="space-y-6">
          <AssetPhotoCard
            assetId={asset.id}
            assetCode={asset.assetCode}
            assetName={asset.name}
            initialHasPhoto={Boolean(asset.photoStorageKey)}
            initialPhotoUpdatedAt={asset.photoUpdatedAt ? asset.photoUpdatedAt.getTime() : null}
            canManagePhoto={canPerform(user.role, "ASSET_PHOTO_MANAGE")}
          />

          <SurfaceCard className="p-5 text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#006B3F]">
              Label QR Aset — Bank Aceh Syariah
            </p>
            <div className="mx-auto mt-3 inline-block rounded-lg border border-slate-200 bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`QR Code untuk aset ${asset.assetCode}`}
                width={180}
                height={180}
              />
            </div>
            <p className="mt-2 font-mono text-sm font-bold text-slate-900">{asset.assetCode}</p>
            <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{scanUrl}</p>
          </SurfaceCard>

          <SurfaceCard className="p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Riwayat Mutasi ({asset.mutations.length})
            </h3>
            {asset.mutations.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Belum ada riwayat mutasi.</p>
            ) : (
              <ul className="mt-3 space-y-2.5 text-xs">
                {asset.mutations.map((m) => (
                  <li key={m.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <p className="font-mono font-semibold text-slate-800">
                      {m.fromUnit.code} &rarr; {m.toUnit.code}
                    </p>
                    <p className="text-slate-600">
                      {formatDateId(m.mutatedAt)} &middot; {m.toHolder}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </SurfaceCard>

          <SurfaceCard className="p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Pemeliharaan ({asset.maintenanceRecords.length}) &amp; Laporan Kerusakan (
              {asset.damageReports.length})
            </h3>
            {asset.maintenanceRecords.length === 0 && asset.damageReports.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Belum ada catatan pemeliharaan/kerusakan.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {asset.maintenanceRecords.slice(0, 4).map((mr) => (
                  <li key={mr.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{mr.type}</span>
                      <StatusBadge status={mr.status} />
                    </div>
                    <p className="mt-1 text-slate-600">{mr.description}</p>
                  </li>
                ))}
                {asset.damageReports.slice(0, 3).map((dr) => (
                  <li key={dr.id} className="rounded-lg border border-amber-100 bg-amber-50/50 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-900">Laporan Kerusakan</span>
                      <StatusBadge status={dr.status} />
                    </div>
                    <p className="mt-1 text-slate-700">{dr.description}</p>
                  </li>
                ))}
              </ul>
            )}
          </SurfaceCard>
        </div>
      </div>
    </PageContainer>
  );
}
