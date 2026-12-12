import type { PrismaClient } from "@prisma/client";
import type { AuthenticatedUser } from "@/infrastructure/auth/session";
import { resolveUserScope } from "@/application/scope/branch-scope";

/**
 * Delegates to the centralized branch-scope resolver.
 * Returns null if the user has global access across the bank,
 * or the explicit list of unit IDs accessible to the user.
 */
export async function resolveAccessibleUnitIds(
  prismaClient: PrismaClient,
  user: AuthenticatedUser
): Promise<string[] | null> {
  const scope = await resolveUserScope(prismaClient, user);
  return scope.accessibleUnitIds;
}

/**
 * Resolves a unit filter (e.g., Kantor Pusat KP or Kantor Cabang KC) into itself plus all direct children (1-level rollup).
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
