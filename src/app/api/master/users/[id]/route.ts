import { NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { validateAdminUserMutation, type DomainUserRole } from "@/domain/rbac";
import { revokeAllUserSessions } from "@/infrastructure/auth/session";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const updateUserSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  unitId: z.string().trim().min(1).optional(),
  role: z.nativeEnum(UserRole).optional(),
  isActive: z.boolean().optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, { permission: "USER_MANAGE_STAF" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembaruan akun tidak valid." },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  const operation =
    parsed.data.isActive === false
      ? "DEACTIVATE"
      : parsed.data.isActive === true && !existing.isActive
        ? "ACTIVATE"
        : "UPDATE";

  const sod = validateAdminUserMutation({
    actorId: auth.user.id,
    actorRole: auth.user.role,
    operation,
    targetUserId: existing.id,
    existingTargetRole: existing.role as DomainUserRole,
    targetRole: parsed.data.role as DomainUserRole | undefined,
  });
  if (!sod.allowed) {
    return NextResponse.json({ error: sod.reason }, { status: 403 });
  }

  if (parsed.data.unitId) {
    const unit = await prisma.unit.findUnique({ where: { id: parsed.data.unitId } });
    if (!unit) {
      return NextResponse.json({ error: "Unit penempatan tidak ditemukan." }, { status: 404 });
    }
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const isDeactivating = parsed.data.isActive === false && existing.isActive;
  const isRoleChanging = parsed.data.role !== undefined && parsed.data.role !== existing.role;

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.unitId !== undefined ? { unitId: parsed.data.unitId } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
      select: {
        id: true,
        nip: true,
        name: true,
        email: true,
        role: true,
        unitId: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        unit: { select: { id: true, code: true, name: true } },
      },
    });

    if (isDeactivating) {
      await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    const action = isDeactivating
      ? "USER_DEACTIVATED"
      : isRoleChanging
        ? "USER_ROLE_CHANGED"
        : "USER_UPDATED";

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action,
        entityType: "USER",
        entityId: user.id,
        summary: isDeactivating
          ? `Akun ${user.email} (${user.role}) dinonaktifkan dan sesi aktif dicabut`
          : `Data akun ${user.email} (${user.role}) diperbarui`,
        notes: parsed.data.notes ?? null,
        metadata: {
          before: {
            name: existing.name,
            unitId: existing.unitId,
            role: existing.role,
            isActive: existing.isActive,
          },
          after: {
            name: user.name,
            unitId: user.unitId,
            role: user.role,
            isActive: user.isActive,
          },
        },
        ipAddress: ip,
      },
    });

    return user;
  });

  // Also ensure revokeAllUserSessions helper is invoked on deactivation for consistency
  if (isDeactivating) {
    await revokeAllUserSessions(prisma, id);
  }

  return NextResponse.json({ user: updated });
}
