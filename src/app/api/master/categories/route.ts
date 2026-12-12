import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveAuditScope } from "@/application/scope/branch-scope";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";
import { getClientIp } from "@/infrastructure/security/client-ip";

const createCategorySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{2,6}$/, "Kode kategori harus 2-6 huruf/angka.")
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, "Nama kategori minimal 2 karakter.").max(80),
  defaultUsefulLifeYears: z.coerce.number().int().min(1).max(50),
  description: z.string().trim().max(255).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "MASTER_MANAGE" });
  if (!auth.ok) return auth.response;

  const categories = await prisma.assetCategory.findMany({
    orderBy: { code: "asc" },
    include: { _count: { select: { assets: true } } },
  });
  return NextResponse.json({ categories });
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

  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data kategori tidak valid." },
      { status: 400 }
    );
  }

  const exists = await prisma.assetCategory.findUnique({ where: { code: parsed.data.code } });
  if (exists) {
    return NextResponse.json(
      { error: `Kode kategori "${parsed.data.code}" sudah terdaftar.` },
      { status: 409 }
    );
  }

  const ip = getClientIp(request.headers, getEnv().TRUST_PROXY);
  const auditScope = await resolveAuditScope(prisma, auth.user.unitId);
  const category = await prisma.$transaction(async (tx) => {
    const created = await tx.assetCategory.create({
      data: {
        code: parsed.data.code,
        name: parsed.data.name,
        defaultUsefulLifeYears: parsed.data.defaultUsefulLifeYears,
        description: parsed.data.description || null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorLabel: `${auth.user.name} (${auth.user.nip})`,
        action: "MASTER_CATEGORY_CREATED",
        entityType: "ASSET_CATEGORY",
        entityId: created.id,
        summary: `Kategori aset ${created.code} - ${created.name} ditambahkan`,
        metadata: {
          after: {
            code: created.code,
            name: created.name,
            defaultUsefulLifeYears: created.defaultUsefulLifeYears,
          },
        },
        ipAddress: ip,
        ...auditScope,
      },
    });
    return created;
  });

  return NextResponse.json({ category }, { status: 201 });
}
