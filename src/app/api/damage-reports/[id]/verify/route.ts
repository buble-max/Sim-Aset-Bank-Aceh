import { NextResponse } from "next/server";
import {
  ApprovalFlow,
  AssetCondition,
  DamageReportStatus,
  RequestStatus,
  RequestType,
  UnitType,
} from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import { formatRequestNumber } from "@/domain/asset-code";
import { canPerform } from "@/domain/rbac";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const verifyDamageSchema = z.object({
  verifiedCondition: z.nativeEnum(AssetCondition),
  verificationNotes: z.string().trim().min(3, "Catatan verifikasi minimal 3 karakter.").max(500),
  createFollowUpRequest: z.enum(["PERBAIKAN", "PENGHAPUSAN"]).optional().nullable(),
});

class ConflictError extends Error {}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const isKepalaKcp = auth.user.role === "KEPALA_KCP";
  if (!canPerform(auth.user.role, "DAMAGE_VERIFY") && !isKepalaKcp) {
    return NextResponse.json(
      { error: "Anda tidak memiliki izin memverifikasi laporan kerusakan." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = verifyDamageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data verifikasi tidak valid." },
      { status: 400 }
    );
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.damageReport.findFirst({
    where: { id, ...filters.damageReports },
    include: {
      asset: {
        include: { unit: { select: { id: true, type: true, parentUnitId: true } } },
      },
    },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }
  if (existing.status !== DamageReportStatus.DILAPORKAN) {
    return NextResponse.json(
      { error: `Laporan kerusakan berstatus ${existing.status} tidak dapat diverifikasi ulang.` },
      { status: 409 }
    );
  }

  // SoD: KEPALA_KCP acting as Stage 1 approver cannot approve their own report
  if (isKepalaKcp && existing.reportedById === auth.user.id) {
    return NextResponse.json(
      { error: "Pelanggaran Segregation of Duties: peninjau tidak boleh sama dengan pelapor." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const now = new Date();
  const auditScope = auditScopeFromUnit(existing.asset.unit);
  const isKcpAsset = existing.asset.unit.type === UnitType.KCP;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Atomic Compare-And-Swap: only transition if still DILAPORKAN
      const cas = await tx.damageReport.updateMany({
        where: { id, status: DamageReportStatus.DILAPORKAN },
        data: {
          status: DamageReportStatus.DITINDAKLANJUTI,
          verifiedById: auth.user.id,
          verifiedAt: now,
          verificationNotes: parsed.data.verificationNotes,
          ...(isKepalaKcp
            ? {
                stage1ReviewedById: auth.user.id,
                stage1ReviewedAt: now,
                stage1ReviewNotes: parsed.data.verificationNotes,
              }
            : {}),
        },
      });
      if (cas.count === 0) {
        throw new ConflictError("Laporan kerusakan sudah diverifikasi oleh permintaan lain.");
      }

      const prevCondition = existing.asset.condition;
      await tx.asset.update({
        where: { id: existing.assetId },
        data: { condition: parsed.data.verifiedCondition },
      });

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action: "DAMAGE_VERIFIED",
          entityType: "DAMAGE_REPORT",
          entityId: id,
          summary: `Laporan kerusakan ${existing.asset.assetCode} diverifikasi oleh ${auth.user.role}: kondisi ${prevCondition} -> ${parsed.data.verifiedCondition}`,
          notes: parsed.data.verificationNotes,
          metadata: {
            assetId: existing.assetId,
            before: { condition: prevCondition, damageStatus: DamageReportStatus.DILAPORKAN },
            after: {
              condition: parsed.data.verifiedCondition,
              damageStatus: DamageReportStatus.DITINDAKLANJUTI,
            },
          },
          ipAddress: ip,
          ...auditScope,
        },
      });

      let linkedRequest = null;
      if (parsed.data.createFollowUpRequest) {
        const reqType = parsed.data.createFollowUpRequest as RequestType;
        const year = now.getUTCFullYear();
        const prefix = reqType === RequestType.PERBAIKAN ? `REQ-PRB-${year}-` : `REQ-HPS-${year}-`;
        const lastReq = await tx.assetRequest.findFirst({
          where: { requestNumber: { startsWith: prefix } },
          orderBy: { requestNumber: "desc" },
          select: { requestNumber: true },
        });
        const nextSeq = lastReq ? (Number(lastReq.requestNumber.slice(prefix.length)) || 0) + 1 : 1;
        const requestNumber = formatRequestNumber(reqType, year, nextSeq);

        const isKcpTwoStageRepair = isKcpAsset && reqType === RequestType.PERBAIKAN;
        const isStage1CompletedByKepalaKcp = isKcpTwoStageRepair && isKepalaKcp;

        linkedRequest = await tx.assetRequest.create({
          data: {
            requestNumber,
            type: reqType,
            assetId: existing.assetId,
            approvalFlow: isKcpTwoStageRepair
              ? ApprovalFlow.TWO_STAGE_KCP
              : ApprovalFlow.SINGLE_STAGE,
            status: isStage1CompletedByKepalaKcp
              ? RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_2
              : isKcpTwoStageRepair
                ? RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_1
                : RequestStatus.MENUNGGU_PERSETUJUAN,
            requestedById: isStage1CompletedByKepalaKcp ? existing.reportedById : auth.user.id,
            ...(isStage1CompletedByKepalaKcp
              ? {
                  stage1ReviewedById: auth.user.id,
                  stage1ReviewedAt: now,
                  stage1ReviewNotes: parsed.data.verificationNotes,
                }
              : {}),
            reason: `Tindak lanjut verifikasi kerusakan: ${parsed.data.verificationNotes}`,
            reportedCondition: parsed.data.verifiedCondition,
          },
        });

        await tx.damageReport.update({
          where: { id },
          data: { linkedRequestId: linkedRequest.id },
        });

        await tx.auditLog.create({
          data: {
            actorId: auth.user.id,
            actorLabel: `${auth.user.name} (${auth.user.nip})`,
            action: isStage1CompletedByKepalaKcp
              ? "REQUEST_STAGE1_APPROVED"
              : "REQUEST_SUBMITTED",
            entityType: "ASSET_REQUEST",
            entityId: linkedRequest.id,
            summary: isStage1CompletedByKepalaKcp
              ? `Pengajuan ${linkedRequest.requestNumber} (${reqType}) disetujui Tahap 1 oleh Kepala KCP dari verifikasi kerusakan ${existing.asset.assetCode}`
              : `Pengajuan ${linkedRequest.requestNumber} (${reqType}) dibuat dari verifikasi kerusakan ${existing.asset.assetCode}`,
            notes: linkedRequest.reason,
            metadata: {
              requestNumber: linkedRequest.requestNumber,
              type: reqType,
              damageReportId: id,
              status: linkedRequest.status,
              approvalFlow: linkedRequest.approvalFlow,
            },
            ipAddress: ip,
            ...auditScope,
          },
        });
      }

      const updatedReport = await tx.damageReport.findUniqueOrThrow({ where: { id } });
      return { report: updatedReport, linkedRequest };
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }
}
