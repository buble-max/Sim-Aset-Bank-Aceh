import { NextResponse } from "next/server";
import { UnitType } from "@prisma/client";
import { z } from "zod";
import { auditScopeFromUnit } from "@/application/scope/branch-scope";
import { validateUnitHierarchy, type DomainUnitType } from "@/domain/unit-hierarchy";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const updateUnitSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  type: z.nativeEnum(UnitType).optional(),
  parentUnitId: z.string().trim().nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  isActive: z.boolean().optional(),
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

  const parsed = updateUnitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data unit tidak valid." },
      { status: 400 }
    );
  }

  const existing = await prisma.unit.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Unit tidak ditemukan." }, { status: 404 });
  }

  if (parsed.data.parentUnitId === id) {
    return NextResponse.json({ error: "Unit tidak boleh menjadi induk bagi dirinya sendiri." }, { status: 400 });
  }

  const nextType = (parsed.data.type ?? existing.type) as DomainUnitType;
  const nextParentId =
    parsed.data.parentUnitId !== undefined ? parsed.data.parentUnitId : existing.parentUnitId;
  let nextParentType: DomainUnitType | null = null;
  if (nextParentId) {
    const parent = await prisma.unit.findUnique({ where: { id: nextParentId } });
    if (!parent) {
      return NextResponse.json({ error: "Unit induk tidak ditemukan." }, { status: 404 });
    }
    nextParentType = parent.type as DomainUnitType;
  }
  const hierarchy = validateUnitHierarchy({ type: nextType, parentUnitType: nextParentType });
  if (!hierarchy.valid) {
    return NextResponse.json({ error: hierarchy.reason }, { status: 400 });
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const unit = await prisma.$transaction(async (tx) => {
    const updated = await tx.unit.update({
      where: { id },
      data: parsed.data,
    });
    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MASTER_UNIT_UPDATED",
        entityType: "UNIT",
        entityId: updated.id,
        summary: `Unit master ${updated.code} diperbarui`,
        metadata: {
          before: { name: existing.name, type: existing.type, isActive: existing.isActive },
          after: { name: updated.name, type: updated.type, isActive: updated.isActive },
        },
        ipAddress: ip,
        ...auditScopeFromUnit(updated),
      },
    });
    return updated;
  });

  return NextResponse.json({ unit });
}
