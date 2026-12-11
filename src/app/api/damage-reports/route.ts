import { NextResponse } from "next/server";
import { DamageReportStatus, DamageSeverity } from "@prisma/client";
import { z } from "zod";
import { resolveAccessibleUnitIds } from "@/application/assets/unit-scope";
import { canPerform } from "@/domain/rbac";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createDamageSchema = z.object({
  assetId: z.string().trim().min(1, "Aset wajib dipilih."),
  severity: z.nativeEnum(DamageSeverity),
  description: z.string().trim().min(5, "Deskripsi kerusakan minimal 5 karakter.").max(1000),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const accessibleUnits = await resolveAccessibleUnitIds(prisma, auth.user);
  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status")?.trim() || "";

  const reports = await prisma.damageReport.findMany({
    where: {
      ...(accessibleUnits ? { asset: { unitId: { in: accessibleUnits } } } : {}),
      ...(statusFilter &&
      Object.values(DamageReportStatus).includes(statusFilter as DamageReportStatus)
        ? { status: statusFilter as DamageReportStatus }
        : {}),
    },
    orderBy: { createdAt: "desc" },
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
      reportedBy: { select: { id: true, name: true, nip: true } },
      verifiedBy: { select: { id: true, name: true, nip: true } },
      linkedRequest: { select: { id: true, requestNumber: true, type: true, status: true } },
    },
  });

  return NextResponse.json({ reports });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "DAMAGE_REPORT" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = createDamageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data laporan kerusakan tidak valid." },
      { status: 400 }
    );
  }

  const asset = await prisma.asset.findUnique({
    where: { id: parsed.data.assetId },
    select: { id: true, assetCode: true, name: true, unitId: true, status: true },
  });
  if (!asset) {
    return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
  }
  if (asset.status === "DIHAPUSKAN") {
    return NextResponse.json(
      { error: "Tidak dapat melaporkan kerusakan pada aset yang sudah dihapuskan." },
      { status: 400 }
    );
  }

  if (!canPerform(auth.user.role, "ASSET_VIEW_ALL")) {
    const accessibleUnits = await resolveAccessibleUnitIds(prisma, auth.user);
    if (accessibleUnits && !accessibleUnits.includes(asset.unitId)) {
      return NextResponse.json(
        { error: "Staf Unit hanya dapat melaporkan kerusakan aset pada unit kerjanya sendiri." },
        { status: 403 }
      );
    }
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  // Note: reporting damage creates DILAPORKAN entry without mutating assets.condition prior to Admin verification
  const report = await prisma.$transaction(async (tx) => {
    const created = await tx.damageReport.create({
      data: {
        assetId: asset.id,
        reportedById: auth.user.id,
        severity: parsed.data.severity,
        description: parsed.data.description,
        status: DamageReportStatus.DILAPORKAN,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "DAMAGE_REPORTED",
        entityType: "DAMAGE_REPORT",
        entityId: created.id,
        summary: `Laporan kerusakan (${created.severity}) pada aset ${asset.assetCode}`,
        notes: parsed.data.description,
        metadata: {
          assetId: asset.id,
          assetCode: asset.assetCode,
          severity: created.severity,
        },
        ipAddress: ip,
      },
    });

    return created;
  });

  return NextResponse.json({ report }, { status: 201 });
}
