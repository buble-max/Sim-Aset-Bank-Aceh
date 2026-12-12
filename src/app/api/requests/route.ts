import { NextResponse } from "next/server";
import { ApprovalFlow, AssetCondition, RequestStatus, RequestType } from "@prisma/client";
import { z } from "zod";
import {
  createPaginationMeta,
  parsePaginationFromUrl,
} from "@/application/common/pagination";
import {
  auditScopeFromUnit,
  getRequestScope,
  isUnitInScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import { formatRequestNumber } from "@/domain/asset-code";
import type { DomainUnitType } from "@/domain/unit-hierarchy";
import { validateWorkflowTransition } from "@/domain/workflow";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const submitRequestSchema = z.object({
  type: z.nativeEnum(RequestType),
  assetId: z.string().trim().min(1, "Aset wajib dipilih."),
  reason: z.string().trim().min(5, "Alasan pengajuan minimal 5 karakter.").max(1000),
  reportedCondition: z.nativeEnum(AssetCondition).optional().nullable(),
  toUnitId: z.string().trim().optional().nullable(),
  toLocationId: z.string().trim().optional().nullable(),
  toHolder: z.string().trim().max(120).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { filters } = await getRequestScope(prisma, auth.user);
  const url = new URL(request.url);
  const paginationParsed = parsePaginationFromUrl(url, 50);
  if (!paginationParsed.success) {
    return NextResponse.json(
      { error: paginationParsed.error.issues[0]?.message ?? "Parameter paginasi tidak valid." },
      { status: 400 }
    );
  }
  const { page, pageSize } = paginationParsed.data;

  const statusFilter = url.searchParams.get("status")?.trim() || "";
  const typeFilter = url.searchParams.get("type")?.trim() || "";

  const where = {
    ...filters.assetRequests,
    ...(statusFilter && Object.values(RequestStatus).includes(statusFilter as RequestStatus)
      ? { status: statusFilter as RequestStatus }
      : {}),
    ...(typeFilter && Object.values(RequestType).includes(typeFilter as RequestType)
      ? { type: typeFilter as RequestType }
      : {}),
  };

  const [total, requests] = await Promise.all([
    prisma.assetRequest.count({ where }),
    prisma.assetRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        asset: {
          select: {
            id: true,
            assetCode: true,
            name: true,
            condition: true,
            status: true,
            unit: { select: { id: true, code: true, name: true, type: true } },
            location: { select: { code: true, name: true } },
          },
        },
        requestedBy: { select: { id: true, name: true, nip: true, role: true } },
        stage1ReviewedBy: { select: { id: true, name: true, nip: true, role: true } },
        reviewedBy: { select: { id: true, name: true, nip: true, role: true } },
        executedBy: { select: { id: true, name: true, nip: true, role: true } },
        fromUnit: { select: { code: true, name: true } },
        toUnit: { select: { code: true, name: true } },
        toLocation: { select: { code: true, name: true } },
      },
    }),
  ]);

  return NextResponse.json({
    requests,
    pagination: createPaginationMeta(page, pageSize, total),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "REQUEST_SUBMIT" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = submitRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pengajuan tidak valid." },
      { status: 400 }
    );
  }

  const data = parsed.data;

  const { scope, filters } = await getRequestScope(prisma, auth.user);
  const asset = await prisma.asset.findFirst({
    where: { id: data.assetId, ...filters.assets },
    include: { unit: { select: { id: true, type: true, parentUnitId: true } } },
  });
  if (!asset) {
    return scopeNotFoundResponse();
  }
  if (asset.status === "DIHAPUSKAN") {
    return NextResponse.json(
      { error: "Tidak dapat membuat pengajuan untuk aset yang sudah dihapuskan." },
      { status: 400 }
    );
  }

  const decision = validateWorkflowTransition({
    action: "SUBMIT",
    actorId: auth.user.id,
    actorRole: auth.user.role,
    requestedById: auth.user.id,
    requestType: data.type,
    assetUnitType: asset.unit.type as DomainUnitType,
    reason: data.reason,
    mutationTarget: {
      toUnitId: data.toUnitId,
      toLocationId: data.toLocationId,
      toHolder: data.toHolder,
    },
  });
  if (!decision.allowed) {
    return NextResponse.json({ error: decision.reason }, { status: 400 });
  }

  const initialStatus = decision.nextStatus as RequestStatus;
  const approvalFlow =
    decision.approvalFlow === "TWO_STAGE_KCP"
      ? ApprovalFlow.TWO_STAGE_KCP
      : ApprovalFlow.SINGLE_STAGE;

  if (data.type === RequestType.MUTASI) {
    const [toUnit, toLocation] = await Promise.all([
      prisma.unit.findUnique({ where: { id: data.toUnitId! } }),
      prisma.location.findUnique({ where: { id: data.toLocationId! } }),
    ]);
    if (!toUnit || !toLocation || toLocation.unitId !== toUnit.id) {
      return NextResponse.json(
        { error: "Unit tujuan atau lokasi tujuan mutasi tidak valid." },
        { status: 400 }
      );
    }
    if (!scope.isGlobal && auth.user.role === "ADMIN_CABANG" && !isUnitInScope(scope, toUnit.id)) {
      return NextResponse.json(
        { error: "Admin Cabang hanya dapat mengajukan mutasi ke unit di dalam cabangnya." },
        { status: 403 }
      );
    }
  }

  const year = new Date().getUTCFullYear();
  const typePrefix =
    data.type === RequestType.MUTASI
      ? `REQ-MUT-${year}-`
      : data.type === RequestType.PERBAIKAN
        ? `REQ-PRB-${year}-`
        : data.type === RequestType.PEMELIHARAAN
          ? `REQ-PML-${year}-`
          : `REQ-HPS-${year}-`;
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  const created = await prisma.$transaction(async (tx) => {
    const lastReq = await tx.assetRequest.findFirst({
      where: { requestNumber: { startsWith: typePrefix } },
      orderBy: { requestNumber: "desc" },
      select: { requestNumber: true },
    });
    const nextSeq = lastReq ? (Number(lastReq.requestNumber.slice(typePrefix.length)) || 0) + 1 : 1;
    const requestNumber = formatRequestNumber(data.type, year, nextSeq);

    const reqRow = await tx.assetRequest.create({
      data: {
        requestNumber,
        type: data.type,
        assetId: asset.id,
        status: initialStatus,
        approvalFlow,
        requestedById: auth.user.id,
        reason: data.reason,
        reportedCondition: data.reportedCondition ?? null,
        fromUnitId: data.type === RequestType.MUTASI ? asset.unitId : null,
        fromLocationId: data.type === RequestType.MUTASI ? asset.locationId : null,
        fromHolder: data.type === RequestType.MUTASI ? asset.holderName : null,
        toUnitId: data.type === RequestType.MUTASI ? data.toUnitId! : null,
        toLocationId: data.type === RequestType.MUTASI ? data.toLocationId! : null,
        toHolder: data.type === RequestType.MUTASI ? data.toHolder!.trim() : null,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "REQUEST_SUBMITTED",
        entityType: "ASSET_REQUEST",
        entityId: reqRow.id,
        summary: `Pengajuan ${reqRow.requestNumber} (${reqRow.type}) untuk aset ${asset.assetCode}`,
        notes: reqRow.reason,
        metadata: {
          requestNumber: reqRow.requestNumber,
          type: reqRow.type,
          assetId: asset.id,
          assetCode: asset.assetCode,
          status: reqRow.status,
        },
        ipAddress: ip,
        ...auditScopeFromUnit(asset.unit),
      },
    });

    return reqRow;
  });

  return NextResponse.json({ request: created }, { status: 201 });
}
