import type { PrismaClient } from "@prisma/client";
import { isUnitInScope, resolveUserScope } from "@/application/scope/branch-scope";
import { calculateStraightLineDepreciation, type DepreciationResult } from "@/domain/depreciation";
import type { AuthenticatedUser } from "@/infrastructure/auth/session";
import { isValidQrTokenFormat } from "@/infrastructure/qr/qr-service";
import { toPublicAssetScanDto, type PublicAssetScanDto } from "./scan-whitelist";

export interface AuthenticatedAssetScanDto extends PublicAssetScanDto {
  id: string;
  brand: string;
  model: string | null;
  specifications: string | null;
  serialNumber: string | null;
  acquisitionDate: string;
  acquisitionCost: number;
  residualValue: number;
  usefulLifeYears: number;
  holderName: string;
  notes: string | null;
  unit: { id: string; code: string; name: string };
  location: { id: string; code: string; name: string; floor: string | null };
  depreciation: DepreciationResult;
  recentMutationsCount: number;
  recentMaintenanceCount: number;
}

export type ScanResolution =
  | { found: false }
  | { found: true; mode: "public"; asset: PublicAssetScanDto }
  | { found: true; mode: "public_restricted"; asset: PublicAssetScanDto }
  | { found: true; mode: "authenticated"; asset: AuthenticatedAssetScanDto };

export async function resolveAssetScan(
  prismaClient: PrismaClient,
  qrToken: string,
  user: AuthenticatedUser | null
): Promise<ScanResolution> {
  // Always validate token format BEFORE touching the database
  if (!isValidQrTokenFormat(qrToken)) {
    return { found: false };
  }

  // Unauthenticated path: query ONLY the minimal columns needed for the 5-field + photo whitelist
  if (!user) {
    const publicRow = await prismaClient.asset.findUnique({
      where: { qrToken },
      select: {
        qrToken: true,
        assetCode: true,
        name: true,
        condition: true,
        status: true,
        photoStorageKey: true,
        photoUpdatedAt: true,
        category: { select: { name: true } },
      },
    });
    if (!publicRow) return { found: false };
    return {
      found: true,
      mode: "public",
      asset: toPublicAssetScanDto(publicRow),
    };
  }

  // Authenticated path: fetch full asset and enforce RBAC unit scope
  const fullRow = await prismaClient.asset.findUnique({
    where: { qrToken },
    include: {
      category: { select: { name: true } },
      unit: { select: { id: true, code: true, name: true } },
      location: { select: { id: true, code: true, name: true, floor: true } },
      _count: { select: { mutations: true, maintenanceRecords: true } },
    },
  });
  if (!fullRow) return { found: false };

  const scope = await resolveUserScope(prismaClient, user);
  if (!isUnitInScope(scope, fullRow.unitId)) {
    return {
      found: true,
      mode: "public_restricted",
      asset: toPublicAssetScanDto(fullRow),
    };
  }

  const depreciation = calculateStraightLineDepreciation({
    acquisitionDate: fullRow.acquisitionDate,
    acquisitionCost: Number(fullRow.acquisitionCost),
    usefulLifeYears: fullRow.usefulLifeYears,
    residualValue: Number(fullRow.residualValue),
    disposedAt: fullRow.disposedAt,
  });

  return {
    found: true,
    mode: "authenticated",
    asset: {
      ...toPublicAssetScanDto(fullRow),
      id: fullRow.id,
      brand: fullRow.brand,
      model: fullRow.model,
      specifications: fullRow.specifications,
      serialNumber: fullRow.serialNumber,
      acquisitionDate: fullRow.acquisitionDate.toISOString().slice(0, 10),
      acquisitionCost: Number(fullRow.acquisitionCost),
      residualValue: Number(fullRow.residualValue),
      usefulLifeYears: fullRow.usefulLifeYears,
      holderName: fullRow.holderName,
      notes: fullRow.notes,
      unit: fullRow.unit,
      location: fullRow.location,
      depreciation,
      recentMutationsCount: fullRow._count.mutations,
      recentMaintenanceCount: fullRow._count.maintenanceRecords,
    },
  };
}
