import { NextResponse } from "next/server";
import { getRequestScope } from "@/application/scope/branch-scope";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "LOOKUP_READ" });
  if (!auth.ok) return auth.response;

  const { filters } = await getRequestScope(prisma, auth.user);

  const [units, locations, categories] = await Promise.all([
    prisma.unit.findMany({
      where: { isActive: true, ...filters.units },
      orderBy: [{ type: "asc" }, { code: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        parentUnitId: true,
      },
    }),
    prisma.location.findMany({
      where: { isActive: true, ...filters.locations },
      orderBy: [{ unitId: "asc" }, { code: "asc" }],
      select: {
        id: true,
        unitId: true,
        code: true,
        name: true,
        floor: true,
      },
    }),
    prisma.assetCategory.findMany({
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        defaultUsefulLifeYears: true,
      },
    }),
  ]);

  return NextResponse.json({ units, locations, categories });
}
