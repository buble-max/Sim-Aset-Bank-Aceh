import { AssetCondition, AssetStatus, type PrismaClient } from "@prisma/client";
import {
  createPaginationMeta,
  MAX_PAGE_SIZE,
  type PaginationMeta,
} from "@/application/common/pagination";
import { getRequestScope, resolveScopedUnitFilter } from "@/application/scope/branch-scope";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";
import type { AuthenticatedUser } from "@/infrastructure/auth/session";

export type ReportType =
  | "assets_by_unit"
  | "condition_summary"
  | "mutation_maintenance"
  | "depreciation";

export const MAX_PDF_EXPORT_ROWS = 1000;
export const MAX_EXCEL_EXPORT_ROWS = 2000;
export const MAX_EXPORT_ROWS = MAX_EXCEL_EXPORT_ROWS;

export interface ReportFilter {
  type: ReportType;
  subType?: "all" | "mutation" | "maintenance";
  unitId?: string;
  categoryId?: string;
  condition?: AssetCondition;
  status?: AssetStatus;
  fromDate?: string;
  toDate?: string;
  asOfDate?: string;
  page?: number;
  pageSize?: number;
}

export interface ReportColumn {
  key: string;
  header: string;
  format?: "text" | "currency" | "number";
}

export interface ReportPayload {
  type: ReportType;
  title: string;
  generatedAt: string;
  filtersApplied: Record<string, string>;
  columns: ReportColumn[];
  rows: Array<Record<string, string | number>>;
  summary: Record<string, number>;
  pagination?: PaginationMeta;
  footnote?: string;
}

export class ReportAccessError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

async function resolveEffectiveUnits(
  prismaClient: PrismaClient,
  user: AuthenticatedUser,
  unitIdFilter?: string
): Promise<string[] | undefined> {
  const { scope } = await getRequestScope(prismaClient, user);
  const res = await resolveScopedUnitFilter(prismaClient, scope, unitIdFilter);
  if (!res.ok) {
    throw new ReportAccessError(res.message, res.status);
  }
  return res.unitIds;
}

export async function generateReport(
  prismaClient: PrismaClient,
  user: AuthenticatedUser,
  filter: ReportFilter,
  options: { enforceExportLimit?: boolean; maxExportRows?: number; paginate?: boolean } = {}
): Promise<ReportPayload> {
  const effectiveUnits = await resolveEffectiveUnits(prismaClient, user, filter.unitId);
  const generatedAt = new Date().toISOString();
  const asOfDate = filter.asOfDate ?? generatedAt.slice(0, 10);
  const effectiveMaxExportRows = options.maxExportRows ?? MAX_EXPORT_ROWS;
  const shouldPaginate = Boolean(options.paginate) && !options.enforceExportLimit;
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, filter.pageSize ?? 50));

  const paginateRows = (allRows: Array<Record<string, string | number>>) => {
    if (!shouldPaginate) {
      return { rows: allRows, pagination: undefined as PaginationMeta | undefined };
    }
    const start = (page - 1) * pageSize;
    return {
      rows: allRows.slice(start, start + pageSize),
      pagination: createPaginationMeta(page, pageSize, allRows.length),
    };
  };

  const filtersApplied: Record<string, string> = {};
  if (filter.unitId) filtersApplied.unitId = filter.unitId;
  if (filter.categoryId) filtersApplied.categoryId = filter.categoryId;
  if (filter.condition) filtersApplied.condition = filter.condition;
  if (filter.status) filtersApplied.status = filter.status;
  if (filter.fromDate) filtersApplied.fromDate = filter.fromDate;
  if (filter.toDate) filtersApplied.toDate = filter.toDate;
  if (filter.subType && filter.subType !== "all") filtersApplied.subType = filter.subType;
  if (filter.type === "depreciation") filtersApplied.asOfDate = asOfDate;

  const limitTake = options.enforceExportLimit ? effectiveMaxExportRows + 1 : undefined;

  if (filter.type === "assets_by_unit") {
    const assets = await prismaClient.asset.findMany({
      where: {
        ...(effectiveUnits ? { unitId: { in: effectiveUnits } } : {}),
        ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
        ...(filter.condition ? { condition: filter.condition } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      take: limitTake,
      orderBy: [{ unit: { code: "asc" } }, { assetCode: "asc" }],
      select: {
        assetCode: true,
        name: true,
        brand: true,
        acquisitionDate: true,
        acquisitionCost: true,
        usefulLifeYears: true,
        residualValue: true,
        disposedAt: true,
        condition: true,
        status: true,
        holderName: true,
        notes: true,
        category: { select: { name: true } },
        unit: { select: { code: true, name: true } },
        location: { select: { name: true } },
      },
    });

    if (options.enforceExportLimit && assets.length > effectiveMaxExportRows) {
      throw new ReportAccessError(
        `Jumlah baris melebihi batas ekspor (${effectiveMaxExportRows} baris). Persempit filter laporan.`,
        400
      );
    }

    let totalAcquisitionCost = 0;
    let totalNetBookValue = 0;

    const rows = assets.map((a) => {
      const dep = calculateStraightLineDepreciation({
        acquisitionDate: a.acquisitionDate,
        acquisitionCost: Number(a.acquisitionCost),
        usefulLifeYears: a.usefulLifeYears,
        residualValue: Number(a.residualValue),
        asOfDate,
        disposedAt: a.disposedAt,
      });
      if (a.status !== AssetStatus.DIHAPUSKAN) {
        totalAcquisitionCost += dep.acquisitionCost;
        totalNetBookValue += dep.netBookValue;
      }
      return {
        assetCode: a.assetCode,
        name: a.name,
        category: a.category.name,
        unitCode: a.unit.code,
        unitName: a.unit.name,
        location: a.location.name,
        holderName: a.holderName,
        condition: a.condition,
        status: a.status,
        acquisitionCost: dep.acquisitionCost,
        netBookValue: dep.netBookValue,
        notes: a.notes ?? "",
      };
    });

    const paged = paginateRows(rows);
    return {
      type: filter.type,
      title: "Laporan Daftar Aset per Unit / Cabang",
      generatedAt,
      filtersApplied,
      columns: [
        { key: "assetCode", header: "Kode Aset", format: "text" },
        { key: "name", header: "Nama Aset", format: "text" },
        { key: "category", header: "Kategori", format: "text" },
        { key: "unitCode", header: "Kode Unit", format: "text" },
        { key: "location", header: "Lokasi", format: "text" },
        { key: "holderName", header: "Pemegang", format: "text" },
        { key: "condition", header: "Kondisi", format: "text" },
        { key: "status", header: "Status", format: "text" },
        { key: "acquisitionCost", header: "Nilai Perolehan", format: "currency" },
        { key: "netBookValue", header: "Nilai Buku", format: "currency" },
        { key: "notes", header: "Catatan", format: "text" },
      ],
      rows: paged.rows,
      pagination: paged.pagination,
      summary: {
        totalCount: rows.length,
        totalAcquisitionCost: Math.round(totalAcquisitionCost),
        totalNetBookValue: Math.round(totalNetBookValue),
      },
    };
  }

  if (filter.type === "condition_summary") {
    const assets = await prismaClient.asset.findMany({
      where: {
        ...(effectiveUnits ? { unitId: { in: effectiveUnits } } : {}),
        ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
        status: { not: AssetStatus.DIHAPUSKAN },
      },
      select: {
        acquisitionDate: true,
        acquisitionCost: true,
        usefulLifeYears: true,
        residualValue: true,
        disposedAt: true,
        condition: true,
        unit: { select: { code: true, name: true } },
        category: { select: { name: true } },
      },
    });

    const map = new Map<
      string,
      {
        unitCode: string;
        unitName: string;
        baik: number;
        rusakRingan: number;
        rusakBerat: number;
        totalUnits: number;
        totalAcquisitionCost: number;
        totalNetBookValue: number;
      }
    >();

    for (const a of assets) {
      const key = a.unit.code;
      const entry = map.get(key) ?? {
        unitCode: a.unit.code,
        unitName: a.unit.name,
        baik: 0,
        rusakRingan: 0,
        rusakBerat: 0,
        totalUnits: 0,
        totalAcquisitionCost: 0,
        totalNetBookValue: 0,
      };
      const dep = calculateStraightLineDepreciation({
        acquisitionDate: a.acquisitionDate,
        acquisitionCost: Number(a.acquisitionCost),
        usefulLifeYears: a.usefulLifeYears,
        residualValue: Number(a.residualValue),
        asOfDate,
        disposedAt: a.disposedAt,
      });
      if (a.condition === AssetCondition.BAIK) entry.baik += 1;
      else if (a.condition === AssetCondition.RUSAK_RINGAN) entry.rusakRingan += 1;
      else entry.rusakBerat += 1;
      entry.totalUnits += 1;
      entry.totalAcquisitionCost += dep.acquisitionCost;
      entry.totalNetBookValue += dep.netBookValue;
      map.set(key, entry);
    }

    const rows = Array.from(map.values())
      .sort((a, b) => a.unitCode.localeCompare(b.unitCode))
      .map((r) => ({
        unitCode: r.unitCode,
        unitName: r.unitName,
        baik: r.baik,
        rusakRingan: r.rusakRingan,
        rusakBerat: r.rusakBerat,
        totalUnits: r.totalUnits,
        totalAcquisitionCost: Math.round(r.totalAcquisitionCost),
        totalNetBookValue: Math.round(r.totalNetBookValue),
      }));

    const paged = paginateRows(rows);
    return {
      type: filter.type,
      title: "Laporan Rekap Kondisi Aset Aktif per Unit",
      generatedAt,
      filtersApplied,
      columns: [
        { key: "unitCode", header: "Kode Unit", format: "text" },
        { key: "unitName", header: "Nama Unit", format: "text" },
        { key: "baik", header: "Baik", format: "number" },
        { key: "rusakRingan", header: "Rusak Ringan", format: "number" },
        { key: "rusakBerat", header: "Rusak Berat", format: "number" },
        { key: "totalUnits", header: "Total Aset", format: "number" },
        { key: "totalAcquisitionCost", header: "Total Perolehan", format: "currency" },
        { key: "totalNetBookValue", header: "Total Nilai Buku", format: "currency" },
      ],
      rows: paged.rows,
      pagination: paged.pagination,
      summary: {
        totalCount: rows.reduce((s, r) => s + Number(r.totalUnits), 0),
        totalBaik: rows.reduce((s, r) => s + Number(r.baik), 0),
        totalRusakRingan: rows.reduce((s, r) => s + Number(r.rusakRingan), 0),
        totalRusakBerat: rows.reduce((s, r) => s + Number(r.rusakBerat), 0),
        totalNetBookValue: rows.reduce((s, r) => s + Number(r.totalNetBookValue), 0),
      },
    };
  }

  if (filter.type === "mutation_maintenance") {
    const dateRange = {
      ...(filter.fromDate ? { gte: new Date(`${filter.fromDate}T00:00:00.000Z`) } : {}),
      ...(filter.toDate ? { lte: new Date(`${filter.toDate}T23:59:59.999Z`) } : {}),
    };
    const hasDateRange = Boolean(filter.fromDate || filter.toDate);

    const [mutations, maintenances] = await Promise.all([
      prismaClient.assetMutation.findMany({
        where: {
          ...(effectiveUnits
            ? {
                OR: [
                  { fromUnitId: { in: effectiveUnits } },
                  { toUnitId: { in: effectiveUnits } },
                ],
              }
            : {}),
          ...(hasDateRange ? { mutatedAt: dateRange } : {}),
        },
        take: limitTake,
        orderBy: { mutatedAt: "desc" },
        select: {
          mutatedAt: true,
          fromHolder: true,
          toHolder: true,
          notes: true,
          asset: { select: { assetCode: true, name: true } },
          fromUnit: { select: { code: true } },
          toUnit: { select: { code: true } },
          executedBy: { select: { name: true } },
        },
      }),
      prismaClient.maintenanceRecord.findMany({
        where: {
          ...(effectiveUnits ? { asset: { unitId: { in: effectiveUnits } } } : {}),
          ...(hasDateRange ? { scheduledDate: dateRange } : {}),
        },
        take: limitTake,
        orderBy: { scheduledDate: "desc" },
        select: {
          type: true,
          status: true,
          scheduledDate: true,
          cost: true,
          vendorName: true,
          description: true,
          asset: { select: { assetCode: true, name: true, unit: { select: { code: true } } } },
          handledBy: { select: { name: true } },
        },
      }),
    ]);

    const mutationRows = mutations.map((m) => ({
      date: m.mutatedAt.toISOString().slice(0, 10),
      activityType: "MUTASI",
      assetCode: m.asset.assetCode,
      assetName: m.asset.name,
      detail: `${m.fromUnit.code} (${m.fromHolder}) -> ${m.toUnit.code} (${m.toHolder})`,
      status: "DIEKSEKUSI",
      actor: m.executedBy.name,
      cost: 0,
    }));
    const maintenanceRows = maintenances.map((mr) => ({
      date: mr.scheduledDate.toISOString().slice(0, 10),
      activityType: `PEMELIHARAAN (${mr.type})`,
      assetCode: mr.asset.assetCode,
      assetName: mr.asset.name,
      detail: `${mr.description}${mr.vendorName ? ` [Vendor: ${mr.vendorName}]` : ""}`,
      status: mr.status,
      actor: mr.handledBy.name,
      cost: Number(mr.cost),
    }));

    const filteredRows: Array<Record<string, string | number>> = (
      filter.subType === "mutation"
        ? mutationRows
        : filter.subType === "maintenance"
          ? maintenanceRows
          : [...mutationRows, ...maintenanceRows]
    ).sort((a, b) => String(b.date).localeCompare(String(a.date)));

    if (options.enforceExportLimit && filteredRows.length > effectiveMaxExportRows) {
      throw new ReportAccessError(
        `Jumlah baris melebihi batas ekspor (${effectiveMaxExportRows} baris). Persempit rentang tanggal.`,
        400
      );
    }

    const totalMaintenanceCost = maintenances.reduce((sum, m) => sum + Number(m.cost), 0);
    const paged = paginateRows(filteredRows);

    return {
      type: filter.type,
      title: "Laporan Mutasi & Pemeliharaan Aset",
      generatedAt,
      filtersApplied,
      columns: [
        { key: "date", header: "Tanggal", format: "text" },
        { key: "activityType", header: "Aktivitas", format: "text" },
        { key: "assetCode", header: "Kode Aset", format: "text" },
        { key: "assetName", header: "Nama Aset", format: "text" },
        { key: "detail", header: "Rincian", format: "text" },
        { key: "status", header: "Status", format: "text" },
        { key: "actor", header: "Pelaksana", format: "text" },
        { key: "cost", header: "Biaya (Rp)", format: "currency" },
      ],
      rows: paged.rows,
      pagination: paged.pagination,
      summary: {
        totalCount: filteredRows.length,
        totalMutations: mutations.length,
        totalMaintenance: maintenances.length,
        totalMaintenanceCost: Math.round(totalMaintenanceCost),
      },
    };
  }

  // Depreciation Report (straight-line strictly via src/domain/depreciation.ts)
  const assets = await prismaClient.asset.findMany({
    where: {
      ...(effectiveUnits ? { unitId: { in: effectiveUnits } } : {}),
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    take: limitTake,
    orderBy: [{ category: { code: "asc" } }, { assetCode: "asc" }],
    select: {
      assetCode: true,
      name: true,
      acquisitionDate: true,
      acquisitionCost: true,
      usefulLifeYears: true,
      residualValue: true,
      status: true,
      disposedAt: true,
      category: { select: { name: true } },
      unit: { select: { code: true } },
    },
  });

  if (options.enforceExportLimit && assets.length > effectiveMaxExportRows) {
    throw new ReportAccessError(
      `Jumlah baris melebihi batas ekspor (${effectiveMaxExportRows} baris). Persempit filter laporan.`,
      400
    );
  }

  let totalCost = 0;
  let totalAccumulated = 0;
  let totalNetBook = 0;

  const rows = assets.map((a) => {
    const dep = calculateStraightLineDepreciation({
      acquisitionDate: a.acquisitionDate,
      acquisitionCost: Number(a.acquisitionCost),
      usefulLifeYears: a.usefulLifeYears,
      residualValue: Number(a.residualValue),
      asOfDate,
      disposedAt: a.disposedAt,
    });
    if (a.status !== AssetStatus.DIHAPUSKAN) {
      totalCost += dep.acquisitionCost;
      totalAccumulated += dep.accumulatedDepreciation;
      totalNetBook += dep.netBookValue;
    }
    return {
      assetCode: a.assetCode,
      name: a.name,
      category: a.category.name,
      unitCode: a.unit.code,
      acquisitionDate: a.acquisitionDate.toISOString().slice(0, 10),
      usefulLifeYears: dep.usefulLifeYears,
      elapsedMonths: dep.elapsedMonths,
      acquisitionCost: dep.acquisitionCost,
      residualValue: dep.residualValue,
      annualDepreciation: dep.annualDepreciation,
      accumulatedDepreciation: dep.accumulatedDepreciation,
      netBookValue: dep.netBookValue,
      status: a.status,
    };
  });

  const paged = paginateRows(rows);
  return {
    type: "depreciation",
    title: `Laporan Penyusutan Aset Metode Garis Lurus (per ${asOfDate})`,
    generatedAt,
    filtersApplied,
    columns: [
      { key: "assetCode", header: "Kode Aset", format: "text" },
      { key: "name", header: "Nama Aset", format: "text" },
      { key: "unitCode", header: "Unit", format: "text" },
      { key: "acquisitionDate", header: "Tgl Perolehan", format: "text" },
      { key: "usefulLifeYears", header: "Umur (Thn)", format: "number" },
      { key: "elapsedMonths", header: "Terpakai (Bln)", format: "number" },
      { key: "acquisitionCost", header: "Nilai Perolehan", format: "currency" },
      { key: "annualDepreciation", header: "Susut / Tahun", format: "currency" },
      { key: "accumulatedDepreciation", header: "Akumulasi Susut", format: "currency" },
      { key: "netBookValue", header: "Nilai Buku", format: "currency" },
      { key: "status", header: "Status", format: "text" },
    ],
    rows: paged.rows,
    pagination: paged.pagination,
    summary: {
      totalCount: rows.length,
      totalAcquisitionCost: Math.round(totalCost),
      totalAccumulatedDepreciation: Math.round(totalAccumulated),
      totalNetBookValue: Math.round(totalNetBook),
    },
    footnote:
      "Metode Garis Lurus (Straight-Line): bulan terpakai dihitung berbasis bulan penuh tanggal perolehan (anniversary-based), berhenti pada tanggal penghapusan untuk aset DIHAPUSKAN. Total nilai buku hanya menghitung aset aktif.",
  };
}
