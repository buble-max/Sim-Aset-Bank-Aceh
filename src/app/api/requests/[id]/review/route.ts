import { NextResponse } from "next/server";
import { RequestStatus } from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import type { DomainUnitType } from "@/domain/unit-hierarchy";
import {
  TERMINAL_REQUEST_STATUSES,
  validateWorkflowTransition,
  type DomainApprovalFlow,
  type DomainRequestStatus,
} from "@/domain/workflow";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const reviewSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  notes: z.string().trim().max(500).optional(),
});

const PENDING_REVIEW_STATUSES = new Set<RequestStatus>([
  RequestStatus.MENUNGGU_PERSETUJUAN,
  RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_1,
  RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_2,
]);

class ConflictError extends Error {}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "REQUEST_REVIEW" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Keputusan peninjauan tidak valid." },
      { status: 400 }
    );
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.assetRequest.findFirst({
    where: { id, ...filters.assetRequests },
    include: {
      asset: {
        select: {
          assetCode: true,
          unit: { select: { id: true, type: true, parentUnitId: true } },
        },
      },
    },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }

  const check = validateWorkflowTransition({
    action: parsed.data.decision,
    actorId: auth.user.id,
    actorRole: auth.user.role,
    requestedById: existing.requestedById,
    stage1ReviewedById: existing.stage1ReviewedById,
    reviewedById: existing.reviewedById,
    currentStatus: existing.status as DomainRequestStatus,
    requestType: existing.type,
    assetUnitType: existing.asset.unit.type as DomainUnitType,
    approvalFlow: existing.approvalFlow as DomainApprovalFlow,
    notes: parsed.data.notes,
  });

  if (!check.allowed) {
    const isTerminalOrNotPending =
      TERMINAL_REQUEST_STATUSES.has(existing.status as DomainRequestStatus) ||
      !PENDING_REVIEW_STATUSES.has(existing.status);
    const isMissingRejectNotes =
      parsed.data.decision === "REJECT" &&
      (!parsed.data.notes || parsed.data.notes.trim().length < 3);

    const status = isTerminalOrNotPending ? 409 : isMissingRejectNotes ? 400 : 403;
    return NextResponse.json({ error: check.reason }, { status });
  }

  const nextStatus = check.nextStatus as RequestStatus;
  const isStage1 = check.stage === 1;
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const now = new Date();
  const auditScope = auditScopeFromUnit(existing.asset.unit);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // Atomic Compare-And-Swap on current pending status: guarantees only one concurrent reviewer succeeds
      const cas = await tx.assetRequest.updateMany({
        where: {
          id,
          status: existing.status,
        },
        data: isStage1
          ? {
              status: nextStatus,
              stage1ReviewedById: auth.user.id,
              stage1ReviewedAt: now,
              stage1ReviewNotes: parsed.data.notes?.trim() || null,
            }
          : {
              status: nextStatus,
              reviewedById: auth.user.id,
              reviewedAt: now,
              reviewNotes: parsed.data.notes?.trim() || null,
            },
      });

      if (cas.count === 0) {
        throw new ConflictError(
          "Pengajuan ini sudah ditinjau atau diubah statusnya oleh proses lain."
        );
      }

      const action = isStage1
        ? parsed.data.decision === "APPROVE"
          ? "REQUEST_STAGE1_APPROVED"
          : "REQUEST_STAGE1_REJECTED"
        : parsed.data.decision === "APPROVE"
          ? "REQUEST_APPROVED"
          : "REQUEST_REJECTED";

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action,
          entityType: "ASSET_REQUEST",
          entityId: id,
          summary: `Pengajuan ${existing.requestNumber} (${existing.asset.assetCode}) ${
            parsed.data.decision === "APPROVE" ? "disetujui" : "ditolak"
          }${isStage1 ? " (Tahap 1)" : ""} oleh ${auth.user.role}`,
          notes: parsed.data.notes?.trim() || null,
          metadata: {
            requestNumber: existing.requestNumber,
            stage: isStage1 ? 1 : check.stage ?? 1,
            approvalFlow: existing.approvalFlow,
            before: { status: existing.status },
            after: {
              status: nextStatus,
              ...(isStage1
                ? { stage1ReviewedById: auth.user.id }
                : { reviewedById: auth.user.id }),
            },
          },
          ipAddress: ip,
          ...auditScope,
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
