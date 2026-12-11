import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { runDemoSeed } from "../../prisma/seed";
import { createTestAppPrisma, resetTestDatabase } from "../helpers/test-db";
import {
  createSession,
  resolveSessionUser,
  revokeAllUserSessions,
  revokeSessionByToken,
} from "@/infrastructure/auth/session";

const TEST_SECRET = "test-session-secret-at-least-32-characters-long";

describe("Server-backed Sessions & Immediate Revocation (asset_bank_test)", () => {
  let appPrisma: PrismaClient;

  beforeAll(async () => {
    await resetTestDatabase();
    appPrisma = createTestAppPrisma();
    await runDemoSeed(appPrisma);
  }, 45_000);

  afterAll(async () => {
    await appPrisma?.$disconnect();
  });

  test("creates session, resolves active user, and immediately invalidates on logout revocation", async () => {
    const staf = await appPrisma.user.findUniqueOrThrow({
      where: { email: "staf@demo.bankaceh.local" },
    });

    const created = await createSession(appPrisma, staf.id, {
      secret: TEST_SECRET,
      ipAddress: "127.0.0.1",
      userAgent: "bun-test",
    });

    const resolved = await resolveSessionUser(appPrisma, created.rawToken, TEST_SECRET);
    expect(resolved).not.toBeNull();
    expect(resolved?.id).toBe(staf.id);
    expect(resolved?.role).toBe("STAF_UNIT");

    await revokeSessionByToken(appPrisma, created.rawToken, TEST_SECRET);

    const afterLogout = await resolveSessionUser(appPrisma, created.rawToken, TEST_SECRET);
    expect(afterLogout).toBeNull();
  });

  test("immediately invalidates existing cookie when user is deactivated or sessions revoked", async () => {
    const staf = await appPrisma.user.findUniqueOrThrow({
      where: { email: "staf@demo.bankaceh.local" },
    });

    const created = await createSession(appPrisma, staf.id, {
      secret: TEST_SECRET,
      ipAddress: "127.0.0.1",
      userAgent: "bun-test",
    });

    expect(await resolveSessionUser(appPrisma, created.rawToken, TEST_SECRET)).not.toBeNull();

    // Simulate user deactivation + session revocation
    await appPrisma.user.update({
      where: { id: staf.id },
      data: { isActive: false },
    });
    await revokeAllUserSessions(appPrisma, staf.id);

    const afterDeactivation = await resolveSessionUser(appPrisma, created.rawToken, TEST_SECRET);
    expect(afterDeactivation).toBeNull();

    // Even if a new session existed while user.isActive = false, resolveSessionUser must return null
    const reactivatedBack = await appPrisma.user.update({
      where: { id: staf.id },
      data: { isActive: true },
    });
    expect(reactivatedBack.isActive).toBe(true);
    // Old revoked token must STILL remain null
    expect(await resolveSessionUser(appPrisma, created.rawToken, TEST_SECRET)).toBeNull();
  });
});
