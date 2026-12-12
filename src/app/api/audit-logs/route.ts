import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestScope } from "@/application/scope/branch-scope";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

const querySchema = z.object({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "AUDIT_VIEW" });
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const raw: Record<string, string | undefined> = {};
  for (const k of ["action", "entityType", "fromDate", "toDate", "page", "pageSize"]) {
    const v = url.searchParams.get(k)?.trim();
    if (v) raw[k] = v;
  }

  const parsed = querySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Parameter filter audit log tidak valid." },
      { status: 400 }
    );
  }

  const { filters } = await getRequestScope(prisma, auth.user);
  const { action, entityType, fromDate, toDate, page, pageSize } = parsed.data;
  const where = {
    ...filters.auditLogs,
    ...(action ? { action } : {}),
    ...(entityType ? { entityType } : {}),
    ...(fromDate || toDate
      ? {
          createdAt: {
            ...(fromDate ? { gte: new Date(`${fromDate}T00:00:00.000Z`) } : {}),
            ...(toDate ? { lte: new Date(`${toDate}T23:59:59.999Z`) } : {}),
          },
        }
      : {}),
  };

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        actorLabel: true,
        action: true,
        entityType: true,
        entityId: true,
        summary: true,
        notes: true,
        metadata: true,
        ipAddress: true,
        scopeUnitId: true,
        scopeBranchId: true,
        createdAt: true,
      },
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return NextResponse.json({
    logs,
    total,
    page,
    pageSize,
    totalPages,
    pagination: { page, pageSize, total, totalPages },
  });
}

export async function PATCH(_request: Request) {
  void _request;
  return NextResponse.json(
    { error: "audit_logs bersifat append-only dan tidak dapat diubah." },
    { status: 405, headers: { Allow: "GET" } }
  );
}

export async function DELETE(_request: Request) {
  void _request;
  return NextResponse.json(
    { error: "audit_logs bersifat append-only dan tidak dapat dihapus." },
    { status: 405, headers: { Allow: "GET" } }
  );
}
