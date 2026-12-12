import { NextResponse } from "next/server";
import { RequestStatus } from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import { validateWorkflowTransition, type DomainRequestStatus } from "@/domain/workflow";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const cancelSchema = z.object({
  notes: z.string().trim().max(300).optional(),
});

class ConflictError extends Error {}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "REQUEST_SUBMIT" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim().length > 0) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = cancelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data pembatalan tidak valid." }, { status: 400 });
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.assetRequest.findFirst({
    where: { id, ...filters.assetRequests },
    include: {
      asset: {
        select: {
          assetCode: true,
          unit: { select: { id: true, parentUnitId: true } },
        },
      },
    },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }

  const check = validateWorkflowTransition({
    action: "CANCEL",
    actorId: auth.user.id,
    actorRole: auth.user.role,
    requestedById: existing.requestedById,
    currentStatus: existing.status as DomainRequestStatus,
    notes: parsed.data.notes,
  });

  if (!check.allowed) {
    const isNotOwner = existing.requestedById !== auth.user.id;
    return NextResponse.json({ error: check.reason }, { status: isNotOwner ? 403 : 409 });
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const cas = await tx.assetRequest.updateMany({
        where: {
          id,
          status: RequestStatus.MENUNGGU_PERSETUJUAN,
          requestedById: auth.user.id,
        },
        data: { status: RequestStatus.DIBATALKAN },
      });

      if (cas.count === 0) {
        throw new ConflictError("Pengajuan tidak dapat dibatalkan karena statusnya sudah berubah.");
      }

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action: "REQUEST_CANCELLED",
          entityType: "ASSET_REQUEST",
          entityId: id,
          summary: `Pengajuan ${existing.requestNumber} (${existing.asset.assetCode}) dibatalkan oleh pengaju`,
          notes: parsed.data.notes?.trim() || null,
          metadata: {
            before: { status: RequestStatus.MENUNGGU_PERSETUJUAN },
            after: { status: RequestStatus.DIBATALKAN },
          },
          ipAddress: ip,
          ...auditScopeFromUnit(existing.asset.unit),
        },
      });

      return tx.assetRequest.findUniqueOrThrow({ where: { id } });
    });

    return NextResponse.json({ request: updated });
  } catch (err) {
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }
}
