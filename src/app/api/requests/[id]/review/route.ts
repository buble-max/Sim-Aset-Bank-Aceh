import { NextResponse } from "next/server";
import { RequestStatus } from "@prisma/client";
import { z } from "zod";
import { validateWorkflowTransition, type DomainRequestStatus } from "@/domain/workflow";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const reviewSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  notes: z.string().trim().max(500).optional(),
});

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

  const existing = await prisma.assetRequest.findUnique({
    where: { id },
    include: { asset: { select: { assetCode: true } } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Pengajuan tidak ditemukan." }, { status: 404 });
  }

  const check = validateWorkflowTransition({
    action: parsed.data.decision,
    actorId: auth.user.id,
    actorRole: auth.user.role,
    requestedById: existing.requestedById,
    reviewedById: existing.reviewedById,
    currentStatus: existing.status as DomainRequestStatus,
    notes: parsed.data.notes,
  });

  if (!check.allowed) {
    const isConflict = existing.status !== RequestStatus.MENUNGGU_PERSETUJUAN;
    const isForbidden = existing.requestedById === auth.user.id;
    return NextResponse.json(
      { error: check.reason },
      { status: isForbidden ? 403 : isConflict ? 409 : 400 }
    );
  }

  const nextStatus = check.nextStatus as RequestStatus;
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // Atomic Compare-And-Swap: guarantees only one concurrent approval/rejection can succeed
      const cas = await tx.assetRequest.updateMany({
        where: {
          id,
          status: RequestStatus.MENUNGGU_PERSETUJUAN,
        },
        data: {
          status: nextStatus,
          reviewedById: auth.user.id,
          reviewedAt: new Date(),
          reviewNotes: parsed.data.notes?.trim() || null,
        },
      });

      if (cas.count === 0) {
        throw new ConflictError("Pengajuan ini sudah ditinjau atau diubah statusnya oleh proses lain.");
      }

      const action =
        parsed.data.decision === "APPROVE" ? "REQUEST_APPROVED" : "REQUEST_REJECTED";

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action,
          entityType: "ASSET_REQUEST",
          entityId: id,
          summary: `Pengajuan ${existing.requestNumber} (${existing.asset.assetCode}) ${
            parsed.data.decision === "APPROVE" ? "disetujui" : "ditolak"
          } oleh Kepala Bagian`,
          notes: parsed.data.notes?.trim() || null,
          metadata: {
            requestNumber: existing.requestNumber,
            before: { status: RequestStatus.MENUNGGU_PERSETUJUAN },
            after: { status: nextStatus, reviewedById: auth.user.id },
          },
          ipAddress: ip,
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
