import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { runDemoSeed } from "../../prisma/seed";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

// Ensure USE_TEST_DB=true BEFORE importing routes that instantiate prisma singleton
process.env.USE_TEST_DB = "true";

describe("Task 5 — Master Data APIs & User Management SoD (asset_bank_test)", () => {
  let adminToken = "";
  let stafToken = "";
  let kabagToken = "";
  let auditorToken = "";
  let adminId = "";
  let kabagId = "";
  let auditorId = "";
  let kpUnitId = "";
  let kcUnitId = "";

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;
  let getLookups: typeof import("@/app/api/lookups/route").GET;
  let postUnit: typeof import("@/app/api/master/units/route").POST;
  let postCategory: typeof import("@/app/api/master/categories/route").POST;
  let getUsers: typeof import("@/app/api/master/users/route").GET;
  let postUser: typeof import("@/app/api/master/users/route").POST;
  let patchUser: typeof import("@/app/api/master/users/[id]/route").PATCH;
  let getMe: typeof import("@/app/api/auth/me/route").GET;

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;
    getLookups = (await import("@/app/api/lookups/route")).GET;
    postUnit = (await import("@/app/api/master/units/route")).POST;
    postCategory = (await import("@/app/api/master/categories/route")).POST;
    getUsers = (await import("@/app/api/master/users/route")).GET;
    postUser = (await import("@/app/api/master/users/route")).POST;
    patchUser = (await import("@/app/api/master/users/[id]/route")).PATCH;
    getMe = (await import("@/app/api/auth/me/route")).GET;

    await runDemoSeed(prisma);

    const [admin, staf, kabag, auditor, kp, kc] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "kabag@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KP" } }),
      prisma.unit.findUniqueOrThrow({ where: { code: "KC-BNA" } }),
    ]);

    adminId = admin.id;
    kabagId = kabag.id;
    auditorId = auditor.id;
    kpUnitId = kp.id;
    kcUnitId = kc.id;

    adminToken = (await createSession(prisma, admin.id)).rawToken;
    stafToken = (await createSession(prisma, staf.id)).rawToken;
    kabagToken = (await createSession(prisma, kabag.id)).rawToken;
    auditorToken = (await createSession(prisma, auditor.id)).rawToken;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("rejects unauthenticated requests to /api/lookups and /api/master/users with 401", async () => {
    const res1 = await getLookups(buildTestRequest("/api/lookups"));
    expect(res1.status).toBe(401);

    const res2 = await getUsers(buildTestRequest("/api/master/users"));
    expect(res2.status).toBe(401);
  });

  test("STAF_UNIT can access /api/lookups (without user PII) but gets 403 on /api/master/*", async () => {
    const lookupRes = await getLookups(
      buildTestRequest("/api/lookups", { cookieToken: stafToken })
    );
    expect(lookupRes.status).toBe(200);
    const lookupJson = (await lookupRes.json()) as Record<string, unknown>;
    expect(Array.isArray(lookupJson.units)).toBe(true);
    expect(Array.isArray(lookupJson.locations)).toBe(true);
    expect(Array.isArray(lookupJson.categories)).toBe(true);
    expect("users" in lookupJson).toBe(false);

    const usersRes = await getUsers(
      buildTestRequest("/api/master/users", { cookieToken: stafToken })
    );
    expect(usersRes.status).toBe(403);

    const unitCreateRes = await postUnit(
      buildTestRequest("/api/master/units", {
        method: "POST",
        cookieToken: stafToken,
        body: { code: "UNAUTH-1", name: "Unauthorized Unit", type: "DIVISI" },
      })
    );
    expect(unitCreateRes.status).toBe(403);
  });

  test("rejects AUDITOR and KEPALA_BAGIAN on master mutations, and rejects missing/evil Origin (CSRF)", async () => {
    const auditorRes = await postCategory(
      buildTestRequest("/api/master/categories", {
        method: "POST",
        cookieToken: auditorToken,
        body: { code: "AUD", name: "Audit Cat", defaultUsefulLifeYears: 4 },
      })
    );
    expect(auditorRes.status).toBe(403);

    const kabagRes = await postCategory(
      buildTestRequest("/api/master/categories", {
        method: "POST",
        cookieToken: kabagToken,
        body: { code: "KBG", name: "Kabag Cat", defaultUsefulLifeYears: 4 },
      })
    );
    expect(kabagRes.status).toBe(403);

    const missingOrigin = await postUnit(
      buildTestRequest("/api/master/units", {
        method: "POST",
        cookieToken: adminToken,
        origin: null,
        body: { code: "CSRF-1", name: "No Origin", type: "DIVISI" },
      })
    );
    expect(missingOrigin.status).toBe(403);

    const evilOrigin = await postUnit(
      buildTestRequest("/api/master/units", {
        method: "POST",
        cookieToken: adminToken,
        origin: "https://evil.attacker.example",
        body: { code: "CSRF-2", name: "Evil Origin", type: "DIVISI" },
      })
    );
    expect(evilOrigin.status).toBe(403);
  });

  test("ADMIN_ASET validates input and creates master unit cleanly", async () => {
    const invalidRes = await postUnit(
      buildTestRequest("/api/master/units", {
        method: "POST",
        cookieToken: adminToken,
        body: { code: "", name: "", type: "DIVISI" },
      })
    );
    expect(invalidRes.status).toBe(400);

    const okRes = await postUnit(
      buildTestRequest("/api/master/units", {
        method: "POST",
        cookieToken: adminToken,
        body: {
          code: "KP-SDM",
          name: "Divisi SDM & Kepatuhan (Dummy)",
          type: "DIVISI",
          parentUnitId: kpUnitId,
        },
      })
    );
    expect(okRes.status).toBe(201);
  });

  test("User Management SoD: ADMIN_ASET blocked from creating/promoting/modifying privileged roles or self", async () => {
    for (const forbiddenRole of ["KEPALA_BAGIAN", "AUDITOR", "ADMIN_ASET"]) {
      const res = await postUser(
        buildTestRequest("/api/master/users", {
          method: "POST",
          cookieToken: adminToken,
          body: {
            nip: `FAKE-${forbiddenRole}`,
            name: `Fake ${forbiddenRole}`,
            email: `fake-${forbiddenRole.toLowerCase()}@demo.bankaceh.local`,
            password: "StrongPass2026!",
            role: forbiddenRole,
            unitId: kpUnitId,
          },
        })
      );
      expect(res.status).toBe(403);
    }

    // Cannot deactivate or alter KEPALA_BAGIAN or AUDITOR
    const modKabag = await patchUser(
      buildTestRequest(`/api/master/users/${kabagId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { isActive: false },
      }),
      { params: Promise.resolve({ id: kabagId }) }
    );
    expect(modKabag.status).toBe(403);

    const modAuditor = await patchUser(
      buildTestRequest(`/api/master/users/${auditorId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { isActive: false },
      }),
      { params: Promise.resolve({ id: auditorId }) }
    );
    expect(modAuditor.status).toBe(403);

    // Cannot change own role or deactivate self
    const selfMod = await patchUser(
      buildTestRequest(`/api/master/users/${adminId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { role: "KEPALA_BAGIAN", isActive: false },
      }),
      { params: Promise.resolve({ id: adminId }) }
    );
    expect(selfMod.status).toBe(403);
  });

  test("ADMIN_ASET creates STAF_UNIT (with audit), cannot promote it, and deactivation revokes active sessions", async () => {
    // 1. Create STAF_UNIT
    const createRes = await postUser(
      buildTestRequest("/api/master/users", {
        method: "POST",
        cookieToken: adminToken,
        body: {
          nip: "DEMO-STF-099",
          name: "Staf Uji Cabang (Dummy)",
          email: "staf-uji@demo.bankaceh.local",
          password: "StrongPass2026!",
          role: "STAF_UNIT",
          unitId: kcUnitId,
        },
      })
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { user: Record<string, unknown> };
    const newStafId = String(createdJson.user.id);
    expect("passwordHash" in createdJson.user).toBe(false);

    const createAudit = await prisma.auditLog.findFirst({
      where: { action: "USER_CREATED", entityId: newStafId },
    });
    expect(createAudit).not.toBeNull();

    // 2. Attempt to promote STAF_UNIT -> KEPALA_BAGIAN must fail with 403
    const promoteRes = await patchUser(
      buildTestRequest(`/api/master/users/${newStafId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { role: "KEPALA_BAGIAN" },
      }),
      { params: Promise.resolve({ id: newStafId }) }
    );
    expect(promoteRes.status).toBe(403);

    // 3. Create active session for new STAF_UNIT, verify /api/auth/me = 200
    const newStafSession = await createSession(prisma, newStafId);
    const meBefore = await getMe(
      buildTestRequest("/api/auth/me", { cookieToken: newStafSession.rawToken })
    );
    expect(meBefore.status).toBe(200);

    // 4. Deactivate STAF_UNIT -> must log USER_DEACTIVATED AND immediately revoke active session
    const deactRes = await patchUser(
      buildTestRequest(`/api/master/users/${newStafId}`, {
        method: "PATCH",
        cookieToken: adminToken,
        body: { isActive: false, notes: "Mutasi keluar cabang" },
      }),
      { params: Promise.resolve({ id: newStafId }) }
    );
    expect(deactRes.status).toBe(200);

    const deactAudit = await prisma.auditLog.findFirst({
      where: { action: "USER_DEACTIVATED", entityId: newStafId },
    });
    expect(deactAudit).not.toBeNull();

    const meAfter = await getMe(
      buildTestRequest("/api/auth/me", { cookieToken: newStafSession.rawToken })
    );
    expect(meAfter.status).toBe(401);
  });
});
