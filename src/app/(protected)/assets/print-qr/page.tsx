import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { resolveAccessibleUnitIds } from "@/application/assets/unit-scope";
import { getCurrentUser } from "@/infrastructure/auth/session";
import { prisma } from "@/infrastructure/db/prisma";
import { generateQrDataUrl } from "@/infrastructure/qr/qr-service";
import { PrintTriggerButton } from "@/components/assets/print-trigger";

export default async function PrintQrPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { ids: rawIds } = await searchParams;
  const ids = (rawIds ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const accessibleUnits = await resolveAccessibleUnitIds(prisma, user);

  const assets = await prisma.asset.findMany({
    where: {
      ...(ids.length > 0 ? { id: { in: ids } } : {}),
      ...(accessibleUnits ? { unitId: { in: accessibleUnits } } : {}),
      status: { not: "DIHAPUSKAN" },
    },
    take: 40,
    orderBy: { assetCode: "asc" },
    include: {
      unit: { select: { code: true, name: true } },
      location: { select: { name: true } },
    },
  });

  const stickers = await Promise.all(
    assets.map(async (asset) => ({
      id: asset.id,
      assetCode: asset.assetCode,
      name: asset.name,
      unitCode: asset.unit.code,
      locationName: asset.location.name,
      qrDataUrl: await generateQrDataUrl(asset.qrToken),
    }))
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/assets"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#006B3F] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kembali ke Daftar Aset</span>
          </Link>
          <h1 className="mt-1 text-xl font-bold text-slate-900">
            Cetak Label QR Aset ({stickers.length} stiker)
          </h1>
        </div>
        <PrintTriggerButton />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
        {stickers.map((s) => (
          <div
            key={s.id}
            className="flex break-inside-avoid items-center gap-3 rounded-lg border-2 border-[#006B3F] bg-white p-3"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={s.qrDataUrl}
              alt={`QR ${s.assetCode}`}
              width={92}
              height={92}
              className="shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#006B3F]">
                PT Bank Aceh Syariah
              </p>
              <p className="mt-0.5 font-mono text-xs font-bold text-slate-900">{s.assetCode}</p>
              <p className="mt-0.5 line-clamp-2 text-xs font-medium text-slate-800">{s.name}</p>
              <p className="mt-1 truncate text-[10px] text-slate-600">
                {s.unitCode} &middot; {s.locationName}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
