import type { PrismaClient } from "@prisma/client";
import { canPerform } from "@/domain/rbac";
import type { AuthenticatedUser } from "@/infrastructure/auth/session";

/**
 * Returns null if the user can view all units across the bank,
 * or the list of unit IDs accessible to a STAF_UNIT user (own unit + child divisions if parent office).
 */
export async function resolveAccessibleUnitIds(
  prismaClient: PrismaClient,
  user: AuthenticatedUser
): Promise<string[] | null> {
  if (canPerform(user.role, "ASSET_VIEW_ALL")) {
    return null;
  }

  const children = await prismaClient.unit.findMany({
    where: { parentUnitId: user.unitId },
    select: { id: true },
  });

  return [user.unitId, ...children.map((c) => c.id)];
}

/**
 * Resolves a unit filter (e.g., Kantor Pusat KP) into itself plus all child divisions (1-level rollup).
 */
export async function expandUnitFilterWithChildren(
  prismaClient: PrismaClient,
  unitId: string
): Promise<string[]> {
  const children = await prismaClient.unit.findMany({
    where: { parentUnitId: unitId },
    select: { id: true },
  });
  return [unitId, ...children.map((c) => c.id)];
}
