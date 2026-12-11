import { NextResponse } from "next/server";
import { AssetCondition, AssetStatus, DamageReportStatus, MaintenanceStatus, RequestStatus } from "@prisma/client";
import { resolveAccessibleUnitIds } from "@/application/assets/unit-scope";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const accessibleUnits = await resolveAccessibleUnitIds(prisma, auth.user);
  const unitWhere = accessibleUnits ? { unitId: { in: accessibleUnits } } : {};

  const [assets, pendingRequests, openDamages, upcomingMaintenance] = await Promise.all([
    prisma.asset.findMany({
      where: unitWhere,
      select: {
        acquisitionDate: true,
        acquisitionCost: true,
        usefulLifeYears: true,
        residualValue: true,
        condition: true,
        status: true,
        disposedAt: true,
        category: { select: { name: true } },
      },
    }),
    prisma.assetRequest.findMany({
      where: {
        status: { in: [RequestStatus.MENUNGGU_PERSETUJUAN, RequestStatus.DISETUJUI] },
        ...(accessibleUnits ? { asset: { unitId: { in: accessibleUnits } } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        requestNumber: true,
        type: true,
        status: true,
        createdAt: true,
        asset: { select: { assetCode: true, name: true } },
        requestedBy: { select: { name: true } },
      },
    }),
    prisma.damageReport.count({
      where: {
        status: DamageReportStatus.DILAPORKAN,
        ...(accessibleUnits ? { asset: { unitId: { in: accessibleUnits } } } : {}),
      },
    }),
    prisma.maintenanceRecord.findMany({
      where: {
        status: { in: [MaintenanceStatus.DIJADWALKAN, MaintenanceStatus.DALAM_PROSES] },
        ...(accessibleUnits ? { asset: { unitId: { in: accessibleUnits } } } : {}),
      },
      orderBy: { scheduledDate: "asc" },
      take: 6,
      select: {
        id: true,
        type: true,
        status: true,
        scheduledDate: true,
        description: true,
        asset: { select: { assetCode: true, name: true } },
      },
    }),
  ]);

  let totalActiveAssets = 0;
  let totalAcquisitionCost = 0;
  let totalNetBookValue = 0;
  let damagedOrInRepairCount = 0;

  const conditionCounts: Record<AssetCondition, number> = {
    BAIK: 0,
    RUSAK_RINGAN: 0,
    RUSAK_BERAT: 0,
  };
  const categoryMap = new Map<string, { name: string; count: number; netBookValue: number }>();

  for (const a of assets) {
    if (a.status === AssetStatus.DIHAPUSKAN) continue;
    totalActiveAssets += 1;

    const dep = calculateStraightLineDepreciation({
      acquisitionDate: a.acquisitionDate,
      acquisitionCost: Number(a.acquisitionCost),
      usefulLifeYears: a.usefulLifeYears,
      residualValue: Number(a.residualValue),
      disposedAt: a.disposedAt,
    });
    totalAcquisitionCost += dep.acquisitionCost;
    totalNetBookValue += dep.netBookValue;

    conditionCounts[a.condition] += 1;
    if (
      a.condition !== AssetCondition.BAIK ||
      a.status === AssetStatus.DALAM_PERBAIKAN
    ) {
      damagedOrInRepairCount += 1;
    }

    const cat = categoryMap.get(a.category.name) ?? {
      name: a.category.name,
      count: 0,
      netBookValue: 0,
    };
    cat.count += 1;
    cat.netBookValue += dep.netBookValue;
    categoryMap.set(a.category.name, cat);
  }

  return NextResponse.json({
    kpis: {
      totalActiveAssets,
      totalAcquisitionCost: Math.round(totalAcquisitionCost),
      totalNetBookValue: Math.round(totalNetBookValue),
      damagedOrInRepairCount,
      pendingApprovalCount: pendingRequests.filter(
        (r) => r.status === RequestStatus.MENUNGGU_PERSETUJUAN
      ).length,
      readyToExecuteCount: pendingRequests.filter((r) => r.status === RequestStatus.DISETUJUI)
        .length,
      openDamageReportsCount: openDamages,
    },
    conditionDistribution: [
      { name: "Baik", code: "BAIK", value: conditionCounts.BAIK },
      { name: "Rusak Ringan", code: "RUSAK_RINGAN", value: conditionCounts.RUSAK_RINGAN },
      { name: "Rusak Berat", code: "RUSAK_BERAT", value: conditionCounts.RUSAK_BERAT },
    ],
    categoryDistribution: Array.from(categoryMap.values()).map((c) => ({
      ...c,
      netBookValue: Math.round(c.netBookValue),
    })),
    pendingRequests,
    upcomingMaintenance,
  });
}
