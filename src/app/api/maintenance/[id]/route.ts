import { NextResponse } from "next/server";
import {
  AssetCondition,
  AssetStatus,
  DamageReportStatus,
  MaintenanceStatus,
} from "@prisma/client";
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

const updateMaintenanceSchema = z.object({
  status: z.enum(["DALAM_PROSES", "SELESAI", "DIBATALKAN"]),
  completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  vendorName: z.string().trim().max(120).optional().nullable(),
  cost: z.coerce.number().min(0).optional(),
  conditionAfter: z.nativeEnum(AssetCondition).optional(),
  notes: z.string().trim().max(500).optional(),
});

const TERMINAL_MAINTENANCE = new Set<MaintenanceStatus>([
  MaintenanceStatus.SELESAI,
  MaintenanceStatus.DIBATALKAN,
]);

class ConflictError extends Error {}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "MAINTENANCE_SCHEDULE_MANAGE" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = updateMaintenanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pemeliharaan tidak valid." },
      { status: 400 }
    );
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.maintenanceRecord.findFirst({
    where: { id, ...filters.maintenanceRecords },
    include: {
      asset: {
        include: { unit: { select: { id: true, parentUnitId: true } } },
      },
    },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }

  if (TERMINAL_MAINTENANCE.has(existing.status)) {
    return NextResponse.json(
      { error: `Status pemeliharaan final (${existing.status}) tidak dapat diubah lagi.` },
      { status: 409 }
    );
  }

  if (parsed.data.status === "SELESAI" && !parsed.data.conditionAfter) {
    return NextResponse.json(
      { error: "Kondisi aset setelah pemeliharaan (conditionAfter) wajib diisi saat menyelesaikan." },
      { status: 400 }
    );
  }

  const nextStatus = parsed.data.status as MaintenanceStatus;
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const todayIso = new Date().toISOString().slice(0, 10);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // Atomic Compare-And-Swap on current status
      const cas = await tx.maintenanceRecord.updateMany({
        where: { id, status: existing.status },
        data: {
          status: nextStatus,
          ...(parsed.data.vendorName !== undefined ? { vendorName: parsed.data.vendorName } : {}),
          ...(parsed.data.cost !== undefined ? { cost: parsed.data.cost.toFixed(2) } : {}),
          ...(nextStatus === MaintenanceStatus.SELESAI
            ? {
                completedDate: new Date(`${parsed.data.completedDate ?? todayIso}T00:00:00.000Z`),
                conditionAfter: parsed.data.conditionAfter,
              }
            : {}),
        },
      });

      if (cas.count === 0) {
        throw new ConflictError("Status pemeliharaan sudah berubah oleh proses lain.");
      }

      if (nextStatus === MaintenanceStatus.SELESAI) {
        await tx.asset.update({
          where: { id: existing.assetId },
          data: {
            ...(existing.asset.status === AssetStatus.DALAM_PERBAIKAN
              ? { status: AssetStatus.AKTIF }
              : {}),
            condition: parsed.data.conditionAfter,
          },
        });

        if (existing.requestId) {
          await tx.damageReport.updateMany({
            where: {
              linkedRequestId: existing.requestId,
              status: { not: DamageReportStatus.SELESAI },
            },
            data: { status: DamageReportStatus.SELESAI },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action:
            nextStatus === MaintenanceStatus.SELESAI
              ? "MAINTENANCE_COMPLETED"
              : "MAINTENANCE_UPDATED",
          entityType: "MAINTENANCE_RECORD",
          entityId: id,
          summary: `Pemeliharaan aset ${existing.asset.assetCode} diubah ${existing.status} -> ${nextStatus}`,
          notes: parsed.data.notes ?? null,
          metadata: {
            assetId: existing.assetId,
            before: { status: existing.status, assetCondition: existing.asset.condition },
            after: {
              status: nextStatus,
              assetCondition: parsed.data.conditionAfter ?? existing.asset.condition,
              cost: parsed.data.cost ?? Number(existing.cost),
            },
          },
          ipAddress: ip,
          ...auditScopeFromUnit(existing.asset.unit),
        },
      });

      return tx.maintenanceRecord.findUniqueOrThrow({ where: { id } });
    });

    return NextResponse.json({ record: { ...updated, cost: Number(updated.cost) } });
  } catch (err) {
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }
}
