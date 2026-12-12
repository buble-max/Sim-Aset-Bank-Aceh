import { NextResponse } from "next/server";
import { AssetCondition, AssetStatus } from "@prisma/client";
import { z } from "zod";
import {
  createPaginationMeta,
  parsePaginationFromUrl,
} from "@/application/common/pagination";
import {
  auditScopeFromUnit,
  getRequestScope,
  isUnitInScope,
  resolveScopedUnitFilter,
} from "@/application/scope/branch-scope";
import { formatAssetCode } from "@/domain/asset-code";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";
import { canPerform } from "@/domain/rbac";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { generateQrToken } from "@/infrastructure/qr/qr-service";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createAssetSchema = z.object({
  name: z.string().trim().min(3, "Nama aset minimal 3 karakter.").max(160),
  categoryId: z.string().trim().min(1, "Kategori wajib dipilih."),
  brand: z.string().trim().min(1, "Merek wajib diisi.").max(80),
  model: z.string().trim().max(100).optional().nullable(),
  specifications: z.string().trim().max(1000).optional().nullable(),
  serialNumber: z.string().trim().max(100).optional().nullable(),
  acquisitionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal perolehan harus YYYY-MM-DD."),
  acquisitionCost: z.coerce.number().min(0, "Nilai perolehan tidak boleh negatif."),
  usefulLifeYears: z.coerce.number().int().min(1).max(50).optional(),
  residualValue: z.coerce.number().min(0).default(0),
  condition: z.nativeEnum(AssetCondition).default(AssetCondition.BAIK),
  unitId: z.string().trim().min(1, "Unit wajib dipilih."),
  locationId: z.string().trim().min(1, "Lokasi wajib dipilih."),
  holderName: z.string().trim().min(2, "Pemegang aset wajib diisi.").max(120),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (
    !canPerform(auth.user.role, "ASSET_VIEW_ALL") &&
    !canPerform(auth.user.role, "ASSET_VIEW_OWN_UNIT")
  ) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const url = new URL(request.url);
  const paginationParsed = parsePaginationFromUrl(url, 50);
  if (!paginationParsed.success) {
    return NextResponse.json(
      { error: paginationParsed.error.issues[0]?.message ?? "Parameter paginasi tidak valid." },
      { status: 400 }
    );
  }
  const { page, pageSize } = paginationParsed.data;

  const q = url.searchParams.get("q")?.trim() || "";
  const unitIdFilter = url.searchParams.get("unitId")?.trim() || "";
  const categoryId = url.searchParams.get("categoryId")?.trim() || "";
  const condition = url.searchParams.get("condition")?.trim() || "";
  const status = url.searchParams.get("status")?.trim() || "";

  const { scope } = await getRequestScope(prisma, auth.user);
  const scopedFilter = await resolveScopedUnitFilter(prisma, scope, unitIdFilter);
  if (!scopedFilter.ok) {
    return NextResponse.json({ error: scopedFilter.message }, { status: scopedFilter.status });
  }
  const effectiveUnitWhere = scopedFilter.unitIds ? { unitId: { in: scopedFilter.unitIds } } : {};

  const where = {
    ...effectiveUnitWhere,
    ...(categoryId ? { categoryId } : {}),
    ...(condition && Object.values(AssetCondition).includes(condition as AssetCondition)
      ? { condition: condition as AssetCondition }
      : {}),
    ...(status && Object.values(AssetStatus).includes(status as AssetStatus)
      ? { status: status as AssetStatus }
      : {}),
    ...(q
      ? {
          OR: [
            { assetCode: { contains: q, mode: "insensitive" as const } },
            { name: { contains: q, mode: "insensitive" as const } },
            { brand: { contains: q, mode: "insensitive" as const } },
            { holderName: { contains: q, mode: "insensitive" as const } },
            { serialNumber: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, summaryRows, assets] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where,
      select: {
        status: true,
        condition: true,
        acquisitionDate: true,
        acquisitionCost: true,
        usefulLifeYears: true,
        residualValue: true,
        disposedAt: true,
      },
    }),
    prisma.asset.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { assetCode: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        category: { select: { id: true, code: true, name: true } },
        unit: { select: { id: true, code: true, name: true } },
        location: { select: { id: true, code: true, name: true, floor: true } },
      },
    }),
  ]);

  let activeAssets = 0;
  let attentionAssets = 0;
  let disposedAssets = 0;
  let totalAcquisitionCost = 0;
  let totalNetBookValue = 0;

  for (const row of summaryRows) {
    if (row.status === AssetStatus.DIHAPUSKAN) {
      disposedAssets += 1;
      continue;
    }
    if (row.status === AssetStatus.AKTIF) {
      activeAssets += 1;
    }
    if (
      row.status === AssetStatus.DALAM_PERBAIKAN ||
      row.condition !== AssetCondition.BAIK
    ) {
      attentionAssets += 1;
    }
    const dep = calculateStraightLineDepreciation({
      acquisitionDate: row.acquisitionDate,
      acquisitionCost: Number(row.acquisitionCost),
      usefulLifeYears: row.usefulLifeYears,
      residualValue: Number(row.residualValue),
      disposedAt: row.disposedAt,
    });
    totalAcquisitionCost += dep.acquisitionCost;
    totalNetBookValue += dep.netBookValue;
  }

  const enriched = assets.map((asset) => {
    const dep = calculateStraightLineDepreciation({
      acquisitionDate: asset.acquisitionDate,
      acquisitionCost: Number(asset.acquisitionCost),
      usefulLifeYears: asset.usefulLifeYears,
      residualValue: Number(asset.residualValue),
      disposedAt: asset.disposedAt,
    });
    return {
      ...asset,
      hasPhoto: Boolean(asset.photoStorageKey),
      acquisitionCost: Number(asset.acquisitionCost),
      residualValue: Number(asset.residualValue),
      depreciation: dep,
    };
  });

  return NextResponse.json({
    assets: enriched,
    pagination: createPaginationMeta(page, pageSize, total),
    summary: {
      totalAssets: total,
      activeAssets,
      attentionAssets,
      disposedAssets,
      totalAcquisitionCost: Math.round(totalAcquisitionCost),
      totalNetBookValue: Math.round(totalNetBookValue),
    },
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "ASSET_CREATE" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = createAssetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data aset tidak valid." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.residualValue > data.acquisitionCost) {
    return NextResponse.json(
      { error: "Nilai residu tidak boleh melebihi nilai perolehan." },
      { status: 400 }
    );
  }

  const { scope } = await getRequestScope(prisma, auth.user);
  if (!isUnitInScope(scope, data.unitId)) {
    return NextResponse.json(
      { error: "Anda hanya dapat mencatat aset pada cabang dan KCP di bawah cakupan Anda." },
      { status: 403 }
    );
  }

  const [category, unit, location] = await Promise.all([
    prisma.assetCategory.findUnique({ where: { id: data.categoryId } }),
    prisma.unit.findUnique({ where: { id: data.unitId } }),
    prisma.location.findUnique({ where: { id: data.locationId } }),
  ]);

  if (!category) {
    return NextResponse.json({ error: "Kategori aset tidak ditemukan." }, { status: 404 });
  }
  if (!unit) {
    return NextResponse.json({ error: "Unit tidak ditemukan." }, { status: 404 });
  }
  if (!location || location.unitId !== unit.id) {
    return NextResponse.json(
      { error: "Lokasi tidak ditemukan atau tidak termasuk dalam unit yang dipilih." },
      { status: 400 }
    );
  }

  const acqYear = Number(data.acquisitionDate.slice(0, 4));
  const usefulLifeYears = data.usefulLifeYears ?? category.defaultUsefulLifeYears;
  const codePrefix = `BAS-${category.code.toUpperCase()}-${acqYear}-`;
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  const created = await prisma.$transaction(async (tx) => {
    const lastAsset = await tx.asset.findFirst({
      where: { assetCode: { startsWith: codePrefix } },
      orderBy: { assetCode: "desc" },
      select: { assetCode: true },
    });

    const lastSeq = lastAsset ? Number(lastAsset.assetCode.slice(codePrefix.length)) || 0 : 0;
    const assetCode = formatAssetCode(category.code, acqYear, lastSeq + 1);
    const qrToken = generateQrToken();

    const asset = await tx.asset.create({
      data: {
        assetCode,
        qrToken,
        name: data.name,
        categoryId: category.id,
        brand: data.brand,
        model: data.model || null,
        specifications: data.specifications || null,
        serialNumber: data.serialNumber || null,
        acquisitionDate: new Date(`${data.acquisitionDate}T00:00:00.000Z`),
        acquisitionCost: data.acquisitionCost.toFixed(2),
        usefulLifeYears,
        residualValue: data.residualValue.toFixed(2),
        condition: data.condition,
        status: AssetStatus.AKTIF,
        unitId: unit.id,
        locationId: location.id,
        holderName: data.holderName,
        notes: data.notes || null,
        createdById: auth.user.id,
      },
      include: {
        category: { select: { id: true, code: true, name: true } },
        unit: { select: { id: true, code: true, name: true } },
        location: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "ASSET_CREATED",
        entityType: "ASSET",
        entityId: asset.id,
        summary: `Aset baru ${asset.assetCode} (${asset.name}) dicatat di unit ${unit.code}`,
        metadata: {
          after: {
            assetCode: asset.assetCode,
            name: asset.name,
            categoryCode: category.code,
            acquisitionDate: data.acquisitionDate,
            acquisitionCost: data.acquisitionCost,
            usefulLifeYears,
            residualValue: data.residualValue,
            unitCode: unit.code,
            locationCode: location.code,
            holderName: asset.holderName,
          },
        },
        ipAddress: ip,
        ...auditScopeFromUnit(unit),
      },
    });

    return asset;
  });

  return NextResponse.json(
    {
      asset: {
        ...created,
        acquisitionCost: Number(created.acquisitionCost),
        residualValue: Number(created.residualValue),
      },
    },
    { status: 201 }
  );
}
