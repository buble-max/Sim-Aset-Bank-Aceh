import { NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { validatePasswordPolicy } from "@/domain/password-policy";
import { validateAdminUserMutation, type DomainUserRole } from "@/domain/rbac";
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

  const users = await prisma.user.findMany({
    orderBy: [{ role: "asc" }, { name: "asc" }],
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

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "USER_MANAGE_STAF" });
  if (!auth.ok) return auth.response;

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

  // Strict Segregation of Duties guard (domain/rbac.ts)
  const sod = validateAdminUserMutation({
    actorId: auth.user.id,
    actorRole: auth.user.role,
    operation: "CREATE",
    targetRole: parsed.data.role as DomainUserRole,
  });
  if (!sod.allowed) {
    return NextResponse.json({ error: sod.reason }, { status: 403 });
  }

  const pwCheck = validatePasswordPolicy(parsed.data.password);
  if (!pwCheck.valid) {
    return NextResponse.json({ error: pwCheck.errors.join(" ") }, { status: 400 });
  }

  const [unit, dupEmail, dupNip] = await Promise.all([
    prisma.unit.findUnique({ where: { id: parsed.data.unitId } }),
    prisma.user.findUnique({ where: { email: parsed.data.email } }),
    prisma.user.findUnique({ where: { nip: parsed.data.nip } }),
  ]);

  if (!unit) {
    return NextResponse.json({ error: "Unit penempatan tidak ditemukan." }, { status: 404 });
  }
  if (dupEmail) {
    return NextResponse.json({ error: "Email sudah terdaftar." }, { status: 409 });
  }
  if (dupNip) {
    return NextResponse.json({ error: "NIP sudah terdaftar." }, { status: 409 });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        nip: parsed.data.nip,
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        role: UserRole.STAF_UNIT,
        unitId: unit.id,
        isActive: true,
      },
      select: {
        id: true,
        nip: true,
        name: true,
        email: true,
        role: true,
        unitId: true,
        isActive: true,
        createdAt: true,
        unit: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "USER_CREATED",
        entityType: "USER",
        entityId: user.id,
        summary: `Akun ${user.email} (${user.role}) dibuat oleh Admin Aset`,
        notes: parsed.data.notes ?? null,
        metadata: {
          after: {
            nip: user.nip,
            name: user.name,
            email: user.email,
            role: user.role,
            unitCode: unit.code,
            isActive: user.isActive,
          },
        },
        ipAddress: ip,
      },
    });

    return user;
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
