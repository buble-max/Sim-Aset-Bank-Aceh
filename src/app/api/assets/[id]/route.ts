import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveAccessibleUnitIds } from "@/application/assets/unit-scope";
import { computeAssetDiff } from "@/domain/asset-diff";
import { calculateStraightLineDepreciation } from "@/domain/depreciation";
import { canPerform } from "@/domain/rbac";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { buildQrScanUrl, generateQrDataUrl } from "@/infrastructure/qr/qr-service";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const LOCKED_WORKFLOW_FIELDS = [
  "unitId",
  "locationId",
  "holderName",
  "status",
  "condition",
  "assetCode",
  "qrToken",
  "disposedAt",
] as const;

const editAssetSchema = z
  .object({
    name: z.string().trim().min(3).max(160).optional(),
    brand: z.string().trim().min(1).max(80).optional(),
    model: z.string().trim().max(100).nullable().optional(),
    specifications: z.string().trim().max(1000).nullable().optional(),
    serialNumber: z.string().trim().max(100).nullable().optional(),
    acquisitionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    acquisitionCost: z.coerce.number().min(0).optional(),
    usefulLifeYears: z.coerce.number().int().min(1).max(50).optional(),
    residualValue: z.coerce.number().min(0).optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    auditNotes: z.string().trim().max(300).optional(),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (
    !canPerform(auth.user.role, "ASSET_VIEW_ALL") &&
    !canPerform(auth.user.role, "ASSET_VIEW_OWN_UNIT")
  ) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const { id } = await context.params;
  const asset = await prisma.asset.findUnique({
    where: { id },
    include: {
      category: true,
      unit: true,
      location: true,
      mutations: {
        orderBy: { mutatedAt: "desc" },
        include: {
          fromUnit: { select: { code: true, name: true } },
          toUnit: { select: { code: true, name: true } },
          fromLocation: { select: { code: true, name: true } },
          toLocation: { select: { code: true, name: true } },
          executedBy: { select: { name: true, nip: true } },
        },
      },
      maintenanceRecords: {
        orderBy: { scheduledDate: "desc" },
        include: {
          handledBy: { select: { name: true, nip: true } },
        },
      },
      damageReports: {
        orderBy: { createdAt: "desc" },
        include: {
          reportedBy: { select: { name: true, nip: true } },
          verifiedBy: { select: { name: true, nip: true } },
        },
      },
    },
  });

  if (!asset) {
    return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
  }

  const accessibleUnits = await resolveAccessibleUnitIds(prisma, auth.user);
  if (accessibleUnits && !accessibleUnits.includes(asset.unitId)) {
    return NextResponse.json(
      { error: "Anda hanya dapat mengakses aset pada unit kerja Anda." },
      { status: 403 }
    );
  }

  const depreciation = calculateStraightLineDepreciation({
    acquisitionDate: asset.acquisitionDate,
    acquisitionCost: Number(asset.acquisitionCost),
    usefulLifeYears: asset.usefulLifeYears,
    residualValue: Number(asset.residualValue),
    disposedAt: asset.disposedAt,
  });

  const qrDataUrl = await generateQrDataUrl(asset.qrToken);
  const scanUrl = buildQrScanUrl(asset.qrToken);

  return NextResponse.json({
    asset: {
      ...asset,
      acquisitionCost: Number(asset.acquisitionCost),
      residualValue: Number(asset.residualValue),
      depreciation,
      qrDataUrl,
      scanUrl,
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "ASSET_EDIT_NON_MUTATION" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  if (body && typeof body === "object") {
    const rawKeys = Object.keys(body as Record<string, unknown>);
    const attemptedLocked = rawKeys.filter((k) =>
      (LOCKED_WORKFLOW_FIELDS as readonly string[]).includes(k)
    );
    if (attemptedLocked.length > 0) {
      return NextResponse.json(
        {
          error: `Field terkunci (${attemptedLocked.join(
            ", "
          )}) tidak dapat diubah langsung. Gunakan alur persetujuan berjenjang atau verifikasi kerusakan.`,
        },
        { status: 400 }
      );
    }
  }

  const parsed = editAssetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembaruan aset tidak valid." },
      { status: 400 }
    );
  }

  const existing = await prisma.asset.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
  }

  const nextCost = parsed.data.acquisitionCost ?? Number(existing.acquisitionCost);
  const nextResidual = parsed.data.residualValue ?? Number(existing.residualValue);
  if (nextResidual > nextCost) {
    return NextResponse.json(
      { error: "Nilai residu tidak boleh melebihi nilai perolehan." },
      { status: 400 }
    );
  }

  const { auditNotes, ...editableInput } = parsed.data;
  const diff = computeAssetDiff(
    {
      name: existing.name,
      brand: existing.brand,
      model: existing.model,
      specifications: existing.specifications,
      serialNumber: existing.serialNumber,
      acquisitionDate: existing.acquisitionDate,
      acquisitionCost: Number(existing.acquisitionCost),
      usefulLifeYears: existing.usefulLifeYears,
      residualValue: Number(existing.residualValue),
      notes: existing.notes,
    },
    editableInput as Record<string, unknown>
  );

  if (!diff.hasChanges) {
    return NextResponse.json({
      asset: {
        ...existing,
        acquisitionCost: Number(existing.acquisitionCost),
        residualValue: Number(existing.residualValue),
      },
      changedFields: [],
    });
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  const updated = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.update({
      where: { id },
      data: {
        ...(editableInput.name !== undefined ? { name: editableInput.name } : {}),
        ...(editableInput.brand !== undefined ? { brand: editableInput.brand } : {}),
        ...(editableInput.model !== undefined ? { model: editableInput.model } : {}),
        ...(editableInput.specifications !== undefined
          ? { specifications: editableInput.specifications }
          : {}),
        ...(editableInput.serialNumber !== undefined
          ? { serialNumber: editableInput.serialNumber }
          : {}),
        ...(editableInput.acquisitionDate !== undefined
          ? { acquisitionDate: new Date(`${editableInput.acquisitionDate}T00:00:00.000Z`) }
          : {}),
        ...(editableInput.acquisitionCost !== undefined
          ? { acquisitionCost: editableInput.acquisitionCost.toFixed(2) }
          : {}),
        ...(editableInput.usefulLifeYears !== undefined
          ? { usefulLifeYears: editableInput.usefulLifeYears }
          : {}),
        ...(editableInput.residualValue !== undefined
          ? { residualValue: editableInput.residualValue.toFixed(2) }
          : {}),
        ...(editableInput.notes !== undefined ? { notes: editableInput.notes } : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "ASSET_UPDATED",
        entityType: "ASSET",
        entityId: asset.id,
        summary: `Data aset ${asset.assetCode} diubah (${diff.changedFields.join(", ")})`,
        notes: auditNotes ?? null,
        metadata: {
          changedFields: diff.changedFields,
          before: diff.before,
          after: diff.after,
        } as object,
        ipAddress: ip,
      },
    });

    return asset;
  });

  return NextResponse.json({
    asset: {
      ...updated,
      acquisitionCost: Number(updated.acquisitionCost),
      residualValue: Number(updated.residualValue),
    },
    changedFields: diff.changedFields,
  });
}

export async function DELETE(request: Request) {
  // Always deny physical deletion to preserve audit integrity
  void request;
  return NextResponse.json(
    {
      error:
        "Penghapusan fisik aset dilarang (405). Ajukan penghapusan aset melalui alur persetujuan berjenjang.",
    },
    { status: 405, headers: { Allow: "GET, PATCH" } }
  );
}
