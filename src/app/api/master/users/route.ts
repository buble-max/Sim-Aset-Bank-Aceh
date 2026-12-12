import { NextResponse } from "next/server";
import { Prisma, UserAccountStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import {
  auditScopeFromUnit,
  getRequestScope,
  isUnitInScope,
} from "@/application/scope/branch-scope";
import { validatePasswordPolicy } from "@/domain/password-policy";
import { canPerform, validateAdminUserMutation, type DomainUserRole } from "@/domain/rbac";
import { validateRoleUnitPlacement, type DomainUnitType } from "@/domain/unit-hierarchy";
import { hashPassword } from "@/infrastructure/auth/password";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createUserSchema = z.object({
  nip: z.string().trim().min(3, "NIP minimal 3 karakter.").max(40),
  name: z.string().trim().min(3, "Nama minimal 3 karakter.").max(120),
  email: z.string().trim().email("Format email tidak valid.").transform((v) => v.toLowerCase()),
  password: z.string().min(1, "Password wajib diisi."),
  role: z.nativeEnum(UserRole).default(UserRole.STAF_UNIT),
  unitId: z.string().trim().min(1, "Unit penempatan wajib dipilih."),
  notes: z.string().trim().max(300).optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "USER_LIST_VIEW" });
  if (!auth.ok) return auth.response;

  const { filters } = await getRequestScope(prisma, auth.user);

  const users = await prisma.user.findMany({
    where: filters.users,
    orderBy: [{ role: "asc" }, { name: "asc" }],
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

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pengguna tidak valid." },
      { status: 400 }
    );
  }

  const { scope } = await getRequestScope(prisma, auth.user);

  // Check unit scope & existence before role placement checks
  const unit = await prisma.unit.findUnique({
    where: { id: parsed.data.unitId },
    select: { id: true, code: true, name: true, type: true, parentUnitId: true },
  });
  if (!unit) {
    return NextResponse.json({ error: "Unit penempatan tidak ditemukan." }, { status: 404 });
  }

  const targetUnitInBranch = isUnitInScope(scope, unit.id);

  // Strict Segregation of Duties guard (domain/rbac.ts)
  const sod = validateAdminUserMutation({
    actorId: auth.user.id,
    actorRole: auth.user.role,
    operation: "CREATE",
    targetRole: parsed.data.role as DomainUserRole,
    targetUnitInActorBranch: targetUnitInBranch,
  });
  if (!sod.allowed) {
    return NextResponse.json({ error: sod.reason }, { status: 403 });
  }

  const placement = validateRoleUnitPlacement(
    parsed.data.role as DomainUserRole,
    unit.type as DomainUnitType
  );
  if (!placement.valid) {
    return NextResponse.json({ error: placement.reason }, { status: 400 });
  }

  const pwCheck = validatePasswordPolicy(parsed.data.password);
  if (!pwCheck.valid) {
    return NextResponse.json({ error: pwCheck.errors.join(" ") }, { status: 400 });
  }

  const [dupEmail, dupNip] = await Promise.all([
    prisma.user.findUnique({ where: { email: parsed.data.email } }),
    prisma.user.findUnique({ where: { nip: parsed.data.nip } }),
  ]);

  if (dupEmail) {
    return NextResponse.json({ error: "Email sudah terdaftar." }, { status: 409 });
  }
  if (dupNip) {
    return NextResponse.json({ error: "NIP sudah terdaftar." }, { status: 409 });
  }

  const initialStatus =
    sod.initialAccountStatus === "MENUNGGU_AKTIVASI"
      ? UserAccountStatus.MENUNGGU_AKTIVASI
      : UserAccountStatus.AKTIF;
  const isActive = initialStatus === UserAccountStatus.AKTIF;

  const passwordHash = await hashPassword(parsed.data.password);
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const auditScope = auditScopeFromUnit(unit);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          nip: parsed.data.nip,
          name: parsed.data.name,
          email: parsed.data.email,
          passwordHash,
          role: parsed.data.role,
          unitId: unit.id,
          isActive,
          accountStatus: initialStatus,
          createdById: auth.user.id,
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
          createdAt: true,
          unit: { select: { id: true, code: true, name: true, type: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          actorLabel: `${auth.user.name} (${auth.user.nip})`,
          action: "USER_CREATED",
          entityType: "USER",
          entityId: user.id,
          summary:
            initialStatus === UserAccountStatus.MENUNGGU_AKTIVASI
              ? `Akun ${user.email} (${user.role}) dibuat oleh ${auth.user.role} dengan status MENUNGGU_AKTIVASI`
              : `Akun ${user.email} (${user.role}) dibuat oleh ${auth.user.role}`,
          notes: parsed.data.notes ?? null,
          metadata: {
            after: {
              nip: user.nip,
              name: user.name,
              email: user.email,
              role: user.role,
              unitCode: unit.code,
              isActive: user.isActive,
              accountStatus: user.accountStatus,
            },
          },
          ipAddress: ip,
          ...auditScope,
        },
      });

      return user;
    });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json(
        {
          error:
            "Kuota akun aktif untuk peran ini pada unit tersebut sudah terisi (maksimal 1 akun aktif per unit) atau NIP/email sudah terdaftar.",
        },
        { status: 409 }
      );
    }
    throw err;
  }
}
