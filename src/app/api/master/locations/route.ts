import { NextResponse } from "next/server";
import { z } from "zod";
import { auditScopeFromUnit } from "@/application/scope/branch-scope";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createLocationSchema = z.object({
  unitId: z.string().trim().min(1, "Unit wajib dipilih."),
  code: z
    .string()
    .trim()
    .min(2, "Kode lokasi minimal 2 karakter.")
    .max(24)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(3, "Nama lokasi minimal 3 karakter.").max(120),
  floor: z.string().trim().max(40).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "MASTER_MANAGE" });
  if (!auth.ok) return auth.response;

  const locations = await prisma.location.findMany({
    orderBy: [{ unitId: "asc" }, { code: "asc" }],
    include: {
      unit: { select: { id: true, code: true, name: true } },
      _count: { select: { assets: true } },
    },
  });

  return NextResponse.json({ locations });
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

  const parsed = createLocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data lokasi tidak valid." },
      { status: 400 }
    );
  }

  const unit = await prisma.unit.findUnique({ where: { id: parsed.data.unitId } });
  if (!unit) {
    return NextResponse.json({ error: "Unit tidak ditemukan." }, { status: 404 });
  }

  const duplicate = await prisma.location.findUnique({
    where: { unitId_code: { unitId: parsed.data.unitId, code: parsed.data.code } },
  });
  if (duplicate) {
    return NextResponse.json(
      { error: `Kode lokasi "${parsed.data.code}" sudah ada pada unit ${unit.code}.` },
      { status: 409 }
    );
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const location = await prisma.$transaction(async (tx) => {
    const created = await tx.location.create({
      data: {
        unitId: parsed.data.unitId,
        code: parsed.data.code,
        name: parsed.data.name,
        floor: parsed.data.floor || null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MASTER_LOCATION_CREATED",
        entityType: "LOCATION",
        entityId: created.id,
        summary: `Lokasi ${created.code} (${created.name}) ditambahkan pada unit ${unit.code}`,
        metadata: { after: { unitCode: unit.code, code: created.code, name: created.name } },
        ipAddress: ip,
        ...auditScopeFromUnit(unit),
      },
    });
    return created;
  });

  return NextResponse.json({ location }, { status: 201 });
}
