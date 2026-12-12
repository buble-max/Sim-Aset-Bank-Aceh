import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveAuditScope } from "@/application/scope/branch-scope";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  defaultUsefulLifeYears: z.coerce.number().int().min(1).max(50).optional(),
  description: z.string().trim().max(255).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "MASTER_MANAGE" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = updateCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data kategori tidak valid." },
      { status: 400 }
    );
  }

  const existing = await prisma.assetCategory.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 404 });
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const auditScope = await resolveAuditScope(prisma, auth.user.unitId);
  const category = await prisma.$transaction(async (tx) => {
    const updated = await tx.assetCategory.update({ where: { id }, data: parsed.data });
    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MASTER_CATEGORY_UPDATED",
        entityType: "ASSET_CATEGORY",
        entityId: updated.id,
        summary: `Kategori aset ${updated.code} diperbarui`,
        metadata: {
          before: {
            name: existing.name,
            defaultUsefulLifeYears: existing.defaultUsefulLifeYears,
          },
          after: {
            name: updated.name,
            defaultUsefulLifeYears: updated.defaultUsefulLifeYears,
          },
        },
        ipAddress: ip,
        ...auditScope,
      },
    });
    return updated;
  });

  return NextResponse.json({ category });
}
