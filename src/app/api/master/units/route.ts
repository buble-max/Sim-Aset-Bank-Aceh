import { NextResponse } from "next/server";
import { UnitType } from "@prisma/client";
import { z } from "zod";
import { auditScopeFromUnit } from "@/application/scope/branch-scope";
import { validateUnitHierarchy, type DomainUnitType } from "@/domain/unit-hierarchy";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createUnitSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Kode unit minimal 2 karakter.")
    .max(20)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(3, "Nama unit minimal 3 karakter.").max(120),
  type: z.nativeEnum(UnitType),
  parentUnitId: z.string().trim().optional().nullable(),
  address: z.string().trim().max(255).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "MASTER_MANAGE" });
  if (!auth.ok) return auth.response;

  const units = await prisma.unit.findMany({
    orderBy: [{ type: "asc" }, { code: "asc" }],
    include: {
      parentUnit: { select: { id: true, code: true, name: true } },
      _count: { select: { assets: true, locations: true, users: true } },
    },
  });

  return NextResponse.json({ units });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "MASTER_MANAGE" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = createUnitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data unit tidak valid." },
      { status: 400 }
    );
  }

  const { code, name, type, parentUnitId, address } = parsed.data;

  let parentType: DomainUnitType | null = null;
  if (parentUnitId) {
    const parent = await prisma.unit.findUnique({ where: { id: parentUnitId } });
    if (!parent) {
      return NextResponse.json({ error: "Unit induk tidak ditemukan." }, { status: 404 });
    }
    parentType = parent.type as DomainUnitType;
  }

  const hierarchy = validateUnitHierarchy({
    type: type as DomainUnitType,
    parentUnitType: parentType,
  });
  if (!hierarchy.valid) {
    return NextResponse.json({ error: hierarchy.reason }, { status: 400 });
  }

  const exists = await prisma.unit.findUnique({ where: { code } });
  if (exists) {
    return NextResponse.json({ error: `Kode unit "${code}" sudah terdaftar.` }, { status: 409 });
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const unit = await prisma.$transaction(async (tx) => {
    const created = await tx.unit.create({
      data: {
        code,
        name,
        type,
        parentUnitId: parentUnitId || null,
        address: address || null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MASTER_UNIT_CREATED",
        entityType: "UNIT",
        entityId: created.id,
        summary: `Unit master ${created.code} - ${created.name} ditambahkan`,
        metadata: { after: { code: created.code, name: created.name, type: created.type } },
        ipAddress: ip,
        ...auditScopeFromUnit(created),
      },
    });
    return created;
  });

  return NextResponse.json({ unit }, { status: 201 });
}
