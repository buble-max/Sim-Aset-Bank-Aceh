import { NextResponse } from "next/server";
import { Prisma, UserAccountStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  isUnitInScope,
  scopeNotFoundResponse,
} from "@/application/scope/branch-scope";
import {
  canPerform,
  validateAdminUserMutation,
  type DomainAccountStatus,
  type DomainUserRole,
} from "@/domain/rbac";
import { validateRoleUnitPlacement, type DomainUnitType } from "@/domain/unit-hierarchy";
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

const SINGLE_SEAT_ROLES = new Set<UserRole>([
  UserRole.ADMIN_CABANG,
  UserRole.KEPALA_CABANG,
  UserRole.KEPALA_KCP,
  UserRole.STAF_KCP,
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (
    !canPerform(auth.user.role, "USER_MANAGE_STAF") &&
    !canPerform(auth.user.role, "USER_MANAGE_BRANCH")
  ) {
    return NextResponse.json(
      { error: "Anda tidak memiliki izin mengelola akun pengguna." },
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

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembaruan akun tidak valid." },
      { status: 400 }
    );
  }

  // Centralized scope check BEFORE returning record (anti-enumeration 404 for non-existent & out-of-scope)
  const { scope, filters } = await getRequestScope(prisma, auth.user);
  const existing = await prisma.user.findFirst({
    where: { id, ...filters.users },
    include: {
      unit: { select: { id: true, code: true, name: true, type: true, parentUnitId: true } },
    },
  });
  if (!existing) {
    return scopeNotFoundResponse();
  }

  const operation =
    parsed.data.isActive === false
      ? "DEACTIVATE"
      : parsed.data.isActive === true &&
          (!existing.isActive || existing.accountStatus !== UserAccountStatus.AKTIF)
        ? "ACTIVATE"
        : "UPDATE";

  const sod = validateAdminUserMutation({
    actorId: auth.user.id,
    actorRole: auth.user.role,
    operation,
    targetUserId: existing.id,
    existingTargetRole: existing.role as DomainUserRole,
    targetRole: parsed.data.role as DomainUserRole | undefined,
    targetAccountStatus: existing.accountStatus as DomainAccountStatus,
    targetCreatedById: existing.createdById,
    targetUnitInActorBranch: isUnitInScope(scope, existing.unitId),
  });
  if (!sod.allowed) {
    return NextResponse.json({ error: sod.reason }, { status: 403 });
  }

  let targetUnit = existing.unit;
  if (parsed.data.unitId && parsed.data.unitId !== existing.unitId) {
    const nextUnit = await prisma.unit.findUnique({
      where: { id: parsed.data.unitId },
      select: { id: true, code: true, name: true, type: true, parentUnitId: true },
    });
    if (!nextUnit) {
      return NextResponse.json({ error: "Unit penempatan tidak ditemukan." }, { status: 404 });
    }
    if (!isUnitInScope(scope, nextUnit.id)) {
      return NextResponse.json(
        { error: "Unit penempatan berada di luar cakupan cabang Anda." },
        { status: 403 }
      );
    }
    const placement = validateRoleUnitPlacement(
      (parsed.data.role ?? existing.role) as DomainUserRole,
      nextUnit.type as DomainUnitType
    );
    if (!placement.valid) {
      return NextResponse.json({ error: placement.reason }, { status: 400 });
    }
    targetUnit = nextUnit;
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const isDeactivating = parsed.data.isActive === false && existing.isActive;
  const isActivating = operation === "ACTIVATE";
  const isRoleChanging = parsed.data.role !== undefined && parsed.data.role !== existing.role;
  const auditScope = auditScopeFromUnit(targetUnit);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const replacedUserIds: string[] = [];

      // Zero-gap handoff: when activating a single-seat role (e.g., KEPALA_CABANG/KEPALA_KCP),
      // atomically deactivate active incumbent(s) & revoke their sessions in the same transaction.
      if (isActivating && SINGLE_SEAT_ROLES.has(existing.role)) {
        const incumbents = await tx.user.findMany({
          where: {
            id: { not: id },
            unitId: targetUnit.id,
            role: existing.role,
            isActive: true,
            accountStatus: UserAccountStatus.AKTIF,
          },
          select: { id: true, email: true, role: true },
        });

        for (const inc of incumbents) {
          replacedUserIds.push(inc.id);
          await tx.user.update({
            where: { id: inc.id },
            data: {
              isActive: false,
              accountStatus: UserAccountStatus.NONAKTIF,
            },
          });
          await tx.session.updateMany({
            where: { userId: inc.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          await tx.auditLog.create({
            data: {
              actorId: auth.user.id,
              actorLabel: `${auth.user.name} (${auth.user.nip})`,
              action: "USER_DEACTIVATED",
              entityType: "USER",
              entityId: inc.id,
              summary: `Pejabat lama ${inc.email} (${inc.role}) otomatis dinonaktifkan saat aktivasi pengganti ${existing.email}`,
              notes: parsed.data.notes ?? null,
              metadata: {
                before: { isActive: true, accountStatus: UserAccountStatus.AKTIF },
                after: { isActive: false, accountStatus: UserAccountStatus.NONAKTIF },
                replacedByUserId: id,
              },
              ipAddress: ip,
              ...auditScope,
            },
          });
        }
      }

      const nextAccountStatus = isDeactivating
        ? UserAccountStatus.NONAKTIF
        : isActivating
          ? UserAccountStatus.AKTIF
          : existing.accountStatus;

      const user = await tx.user.update({
        where: { id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.unitId !== undefined ? { unitId: parsed.data.unitId } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          accountStatus: nextAccountStatus,
          ...(isActivating
            ? {
                activatedById: auth.user.id,
                activatedAt: new Date(),
              }
            : {}),
        },
        select: {
          id: true,
          nip: true,
          name: true,
          email: true,
          role: true,
          unitId: true,
          isActive: true,
          accountStatus: true,
          createdById: true,
          activatedById: true,
          activatedAt: true,
          lastLoginAt: true,
          createdAt: true,
          unit: { select: { id: true, code: true, name: true, type: true } },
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
        : isActivating
          ? "USER_ACTIVATED"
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
            : isActivating
              ? `Akun ${user.email} (${user.role}) diaktifkan oleh ${auth.user.role}`
              : `Data akun ${user.email} (${user.role}) diperbarui`,
          notes: parsed.data.notes ?? null,
          metadata: {
            before: {
              name: existing.name,
              unitId: existing.unitId,
              role: existing.role,
              isActive: existing.isActive,
              accountStatus: existing.accountStatus,
            },
            after: {
              name: user.name,
              unitId: user.unitId,
              role: user.role,
              isActive: user.isActive,
              accountStatus: user.accountStatus,
              ...(replacedUserIds.length > 0 ? { replacedUserIds } : {}),
            },
          },
          ipAddress: ip,
          ...auditScope,
        },
      });

      return { user, replacedUserIds };
    });

    if (isDeactivating) {
      await revokeAllUserSessions(prisma, id);
    }
    for (const replacedId of result.replacedUserIds) {
      await revokeAllUserSessions(prisma, replacedId);
    }

    return NextResponse.json({ user: result.user, replacedUserIds: result.replacedUserIds });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json(
        { error: "Kuota akun aktif untuk peran ini pada unit tersebut sudah terisi." },
        { status: 409 }
      );
    }
    throw err;
  }
}
