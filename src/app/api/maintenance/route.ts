import { NextResponse } from "next/server";
import { MaintenanceStatus, MaintenanceType } from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createScheduledMaintenanceSchema = z.object({
  assetId: z.string().trim().min(1, "Aset wajib dipilih."),
  type: z.nativeEnum(MaintenanceType).default(MaintenanceType.TERJADWAL),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal jadwal harus YYYY-MM-DD."),
  vendorName: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().min(5, "Deskripsi pemeliharaan minimal 5 karakter.").max(1000),
  cost: z.coerce.number().min(0).default(0),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "MAINTENANCE_VIEW" });
  if (!auth.ok) return auth.response;

  const { filters } = await getRequestScope(prisma, auth.user);
  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status")?.trim() || "";

  const records = await prisma.maintenanceRecord.findMany({
    where: {
      ...filters.maintenanceRecords,
      ...(statusFilter &&
      Object.values(MaintenanceStatus).includes(statusFilter as MaintenanceStatus)
        ? { status: statusFilter as MaintenanceStatus }
        : {}),
    },
    orderBy: [{ scheduledDate: "desc" }, { createdAt: "desc" }],
    include: {
      asset: {
        select: {
          id: true,
          assetCode: true,
          name: true,
          condition: true,
          status: true,
          unit: { select: { code: true, name: true } },
        },
      },
      handledBy: { select: { id: true, name: true, nip: true } },
      request: { select: { id: true, requestNumber: true, status: true } },
    },
  });

  return NextResponse.json({
    records: records.map((r) => ({ ...r, cost: Number(r.cost) })),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "MAINTENANCE_SCHEDULE_MANAGE" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = createScheduledMaintenanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data jadwal pemeliharaan tidak valid." },
      { status: 400 }
    );
  }

  // Strict SoD: corrective repairs (PERBAIKAN) cannot be created directly; must go through Kepala Bagian approval
  if (parsed.data.type !== MaintenanceType.TERJADWAL) {
    return NextResponse.json(
      {
        error:
          "Pelanggaran Segregation of Duties: perbaikan kerusakan (PERBAIKAN) tidak boleh dibuat langsung. Buat pengajuan PERBAIKAN untuk disetujui Kepala Bagian terlebih dahulu.",
      },
      { status: 403 }
    );
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const asset = await prisma.asset.findFirst({
    where: { id: parsed.data.assetId, ...filters.assets },
    include: { unit: { select: { id: true, parentUnitId: true } } },
  });
  if (!asset) {
    return scopeNotFoundResponse();
  }
  if (asset.status === "DIHAPUSKAN") {
    return NextResponse.json(
      { error: "Tidak dapat menjadwalkan pemeliharaan pada aset yang sudah dihapuskan." },
      { status: 400 }
    );
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.maintenanceRecord.create({
      data: {
        assetId: asset.id,
        requestId: null,
        type: MaintenanceType.TERJADWAL,
        status: MaintenanceStatus.DIJADWALKAN,
        scheduledDate: new Date(`${parsed.data.scheduledDate}T00:00:00.000Z`),
        vendorName: parsed.data.vendorName || null,
        description: parsed.data.description,
        cost: parsed.data.cost.toFixed(2),
        handledById: auth.user.id,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MAINTENANCE_SCHEDULED",
        entityType: "MAINTENANCE_RECORD",
        entityId: created.id,
        summary: `Pemeliharaan terjadwal untuk aset ${asset.assetCode} pada ${parsed.data.scheduledDate}`,
        notes: parsed.data.description,
        metadata: {
          assetId: asset.id,
          assetCode: asset.assetCode,
          scheduledDate: parsed.data.scheduledDate,
          cost: parsed.data.cost,
        },
        ipAddress: ip,
        ...auditScopeFromUnit(asset.unit),
      },
    });

    return created;
  });

  return NextResponse.json({ record: { ...record, cost: Number(record.cost) } }, { status: 201 });
}
