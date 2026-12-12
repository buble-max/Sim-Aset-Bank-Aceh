import { NextResponse } from "next/server";
import { z } from "zod";
import { auditScopeFromUnit } from "@/application/scope/branch-scope";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const updateLocationSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  floor: z.string().trim().max(40).nullable().optional(),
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

  const parsed = updateLocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data lokasi tidak valid." },
      { status: 400 }
    );
  }

  const existing = await prisma.location.findUnique({
    where: { id },
    include: { unit: { select: { id: true, parentUnitId: true } } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Lokasi tidak ditemukan." }, { status: 404 });
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const location = await prisma.$transaction(async (tx) => {
    const updated = await tx.location.update({ where: { id }, data: parsed.data });
    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MASTER_LOCATION_UPDATED",
        entityType: "LOCATION",
        entityId: updated.id,
        summary: `Lokasi ${updated.code} diperbarui`,
        metadata: {
          before: { name: existing.name, floor: existing.floor, isActive: existing.isActive },
          after: { name: updated.name, floor: updated.floor, isActive: updated.isActive },
        },
        ipAddress: ip,
        ...auditScopeFromUnit(existing.unit),
      },
    });
    return updated;
  });

  return NextResponse.json({ location });
}
