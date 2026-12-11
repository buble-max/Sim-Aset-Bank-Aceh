import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { PrismaClient, RequestType } from "@prisma/client";
import { assertSeedAllowed, runDemoSeed } from "../../prisma/seed";
import { createTestAppPrisma, getTestDbUrls, resetTestDatabase } from "../helpers/test-db";

describe("Database Security & Append-Only Guards (asset_bank_test)", () => {
  let appPrisma: PrismaClient;
  let ownerSql: SQL;
  let appSql: SQL;

  beforeAll(async () => {
    await resetTestDatabase();
    const { appUrl, migrationUrl } = getTestDbUrls();
    appPrisma = createTestAppPrisma();
    ownerSql = new SQL({ url: migrationUrl, max: 1 });
    appSql = new SQL({ url: appUrl, max: 1 });
  }, 60_000);

  afterAll(async () => {
    await appPrisma?.$disconnect();
    await ownerSql?.close();
    await appSql?.close();
  });

  test("seed refuses to run in production without ALLOW_DEMO_SEED=true", () => {
    expect(() => assertSeedAllowed({ NODE_ENV: "production" })).toThrow(/production/i);
    expect(() =>
      assertSeedAllowed({ NODE_ENV: "production", ALLOW_DEMO_SEED: "false" })
    ).toThrow(/production/i);
    expect(() =>
      assertSeedAllowed({ NODE_ENV: "production", ALLOW_DEMO_SEED: "true" })
    ).not.toThrow();
  });

  test(
    "demo seed runs cleanly via restricted app user and does NOT duplicate audit_logs on re-run",
    async () => {
      await runDemoSeed(appPrisma);
      const countAfterFirst = await appPrisma.auditLog.count();
      expect(countAfterFirst).toBe(1);

      await runDemoSeed(appPrisma);
      const countAfterSecond = await appPrisma.auditLog.count();
      expect(countAfterSecond).toBe(1);
    },
    45_000
  );

  test("audit_logs allows INSERT via restricted app user", async () => {
    const entry = await appPrisma.auditLog.create({
      data: {
        actorId: null,
        actorLabel: "TEST_RUNNER",
        action: "TEST_APPEND_EVENT",
        entityType: "TEST",
        entityId: "guard-check-1",
        summary: "Verifikasi append-only audit_logs",
      },
    });
    expect(entry.id).toBeDefined();
  });

  test("audit_logs rejects UPDATE, DELETE, and TRUNCATE even as schema owner (triggers)", async () => {
    await expect(
      ownerSql.unsafe(`UPDATE public.audit_logs SET summary = 'tampered'`)
    ).rejects.toThrow(/append-only/i);

    await expect(
      ownerSql.unsafe(`DELETE FROM public.audit_logs`)
    ).rejects.toThrow(/append-only/i);

    await expect(
      ownerSql.unsafe(`TRUNCATE TABLE public.audit_logs`)
    ).rejects.toThrow(/append-only/i);
  });

  test("restricted app user has no UPDATE/DELETE/TRUNCATE privilege on audit_logs and no DDL", async () => {
    await expect(
      appSql.unsafe(`UPDATE public.audit_logs SET summary = 'tampered'`)
    ).rejects.toThrow(/permission denied|append-only/i);

    await expect(
      appSql.unsafe(`DELETE FROM public.audit_logs`)
    ).rejects.toThrow(/permission denied|append-only/i);

    await expect(
      appSql.unsafe(`TRUNCATE TABLE public.audit_logs`)
    ).rejects.toThrow(/permission denied|must be owner|append-only/i);

    await expect(
      appSql.unsafe(`DROP TABLE public.audit_logs`)
    ).rejects.toThrow(/must be owner|permission denied/i);

    await expect(
      appSql.unsafe(`DELETE FROM public.assets`)
    ).rejects.toThrow(/permission denied/i);
  });

  test("asset_requests CHECK constraint rejects self-approval (reviewed_by_id = requested_by_id)", async () => {
    const asset = await appPrisma.asset.findFirstOrThrow();
    const user = await appPrisma.user.findFirstOrThrow();

    const attempt = async () =>
      appPrisma.assetRequest.create({
        data: {
          requestNumber: "REQ-MUT-2026-9999",
          type: RequestType.MUTASI,
          assetId: asset.id,
          requestedById: user.id,
          reviewedById: user.id,
          reason: "Self-approval attempt should fail at DB constraint",
        },
      });

    await expect(attempt()).rejects.toThrow(/chk_asset_requests_reviewer_not_requester|check constraint/i);
  });
});
