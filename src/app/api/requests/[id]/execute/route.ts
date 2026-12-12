import { NextResponse } from "next/server";
import {
  AssetStatus,
  DamageReportStatus,
  MaintenanceStatus,
  MaintenanceType,
  RequestStatus,
  RequestType,
} from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import type { DomainUnitType } from "@/domain/unit-hierarchy";
import { validateWorkflowTransition, type DomainRequestStatus } from "@/domain/workflow";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const executeSchema = z.object({
  notes: z.string().trim().max(500).optional(),
  vendorName: z.string().trim().max(120).optional().nullable(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

class ConflictError extends Error {}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "REQUEST_EXECUTE" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim().length > 0) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = executeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data eksekusi tidak valid." },
      { status: 400 }
    );
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.assetRequest.findFirst({
    where: { id, ...filters.assetRequests },
    include: {
      asset: {
        include: { unit: { select: { id: true, type: true, parentUnitId: true } } },
      },
    },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }

  const check = validateWorkflowTransition({
    action: "EXECUTE",
    actorId: auth.user.id,
    actorRole: auth.user.role,
    requestedById: existing.requestedById,
    stage1ReviewedById: existing.stage1ReviewedById,
    reviewedById: existing.reviewedById,
    currentStatus: existing.status as DomainRequestStatus,
    assetUnitType: existing.asset.unit.type as DomainUnitType,
    notes: parsed.data.notes,
  });

  if (!check.allowed) {
    const isSoDViolation = existing.reviewedById === auth.user.id;
    return NextResponse.json(
      { error: check.reason },
      { status: isSoDViolation ? 403 : 409 }
    );
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const now = new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Atomic Compare-And-Swap: strictly transition DISETUJUI -> DIEKSEKUSI once
      const cas = await tx.assetRequest.updateMany({
        where: {
          id,
          status: RequestStatus.DISETUJUI,
        },
        data: {
          status: RequestStatus.DIEKSEKUSI,
          executedById: auth.user.id,
          executedAt: now,
          executionNotes: parsed.data.notes?.trim() || null,
        },
      });

      if (cas.count === 0) {
        throw new ConflictError("Pengajuan sudah dieksekusi atau statusnya berubah oleh proses lain.");
      }

      if (existing.type === RequestType.MUTASI) {
        if (!existing.toUnitId || !existing.toLocationId || !existing.toHolder) {
          throw new ConflictError("Data tujuan mutasi tidak lengkap.");
        }

        await tx.asset.update({
          where: { id: existing.assetId },
          data: {
            unitId: existing.toUnitId,
            locationId: existing.toLocationId,
            holderName: existing.toHolder,
          },
        });

        await tx.assetMutation.create({
          data: {
            assetId: existing.assetId,
            requestId: existing.id,
            fromUnitId: existing.fromUnitId ?? existing.asset.unitId,
            fromLocationId: existing.fromLocationId ?? existing.asset.locationId,
            fromHolder: existing.fromHolder ?? existing.asset.holderName,
            toUnitId: existing.toUnitId,
            toLocationId: existing.toLocationId,
            toHolder: existing.toHolder,
            mutatedAt: now,
            executedById: auth.user.id,
            notes: parsed.data.notes?.trim() || existing.reason,
          },
        });
      } else if (existing.type === RequestType.PERBAIKAN) {
        await tx.asset.update({
          where: { id: existing.assetId },
          data: { status: AssetStatus.DALAM_PERBAIKAN },
        });

        await tx.maintenanceRecord.create({
          data: {
            assetId: existing.assetId,
            requestId: existing.id,
            type: MaintenanceType.PERBAIKAN,
            status: MaintenanceStatus.DALAM_PROSES,
            scheduledDate: parsed.data.scheduledDate
              ? new Date(`${parsed.data.scheduledDate}T00:00:00.000Z`)
              : new Date(now.toISOString().slice(0, 10) + "T00:00:00.000Z"),
            vendorName: parsed.data.vendorName || null,
            description: parsed.data.notes?.trim() || existing.reason,
            handledById: auth.user.id,
          },
        });
      } else if (existing.type === RequestType.PEMELIHARAAN) {
        await tx.maintenanceRecord.create({
          data: {
            assetId: existing.assetId,
            requestId: existing.id,
            type: MaintenanceType.TERJADWAL,
            status: MaintenanceStatus.DIJADWALKAN,
            scheduledDate: parsed.data.scheduledDate
              ? new Date(`${parsed.data.scheduledDate}T00:00:00.000Z`)
              : new Date(now.toISOString().slice(0, 10) + "T00:00:00.000Z"),
            vendorName: parsed.data.vendorName || null,
            description: parsed.data.notes?.trim() || existing.reason,
            handledById: auth.user.id,
          },
        });
      } else if (existing.type === RequestType.PENGHAPUSAN) {
        // Soft-disposal only (never physically delete assets)
        await tx.asset.update({
          where: { id: existing.assetId },
          data: {
            status: AssetStatus.DIHAPUSKAN,
            disposedAt: now,
          },
        });

        await tx.damageReport.updateMany({
          where: { linkedRequestId: existing.id, status: { not: DamageReportStatus.SELESAI } },
          data: { status: DamageReportStatus.SELESAI },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action: "REQUEST_EXECUTED",
          entityType: "ASSET_REQUEST",
          entityId: id,
          summary: `Pengajuan ${existing.requestNumber} (${existing.type}) pada aset ${existing.asset.assetCode} dieksekusi oleh Admin Aset`,
          notes: parsed.data.notes?.trim() || null,
          metadata: {
            requestNumber: existing.requestNumber,
            type: existing.type,
            assetId: existing.assetId,
            before: { status: RequestStatus.DISETUJUI },
            after: { status: RequestStatus.DIEKSEKUSI, executedById: auth.user.id },
          },
          ipAddress: ip,
          ...auditScopeFromUnit(existing.asset.unit),
        },
      });

      return tx.assetRequest.findUniqueOrThrow({ where: { id } });
    });

    return NextResponse.json({ request: result });
  } catch (err) {
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }
}
