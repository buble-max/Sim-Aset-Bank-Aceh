import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { runDemoSeed } from "../../prisma/seed";
import nextConfig from "../../next.config";
import { buildTestRequest, resetTestDatabase } from "../helpers/test-db";

process.env.USE_TEST_DB = "true";

describe("Task 10 — Security & SoD Final Matrix Audit (asset_bank_test)", () => {
  let adminToken = "";
  let stafToken = "";
  let kabagToken = "";
  let auditorToken = "";
  let sampleId = "c000000000000000000000001";

  let prisma: typeof import("@/infrastructure/db/prisma").prisma;
  let createSession: typeof import("@/infrastructure/auth/session").createSession;

  // All mutating API handlers across the application
  let postLogin: typeof import("@/app/api/auth/login/route").POST;
  let postLogout: typeof import("@/app/api/auth/logout/route").POST;
  let postUnits: typeof import("@/app/api/master/units/route").POST;
  let patchUnit: typeof import("@/app/api/master/units/[id]/route").PATCH;
  let postLocations: typeof import("@/app/api/master/locations/route").POST;
  let patchLocation: typeof import("@/app/api/master/locations/[id]/route").PATCH;
  let postCategories: typeof import("@/app/api/master/categories/route").POST;
  let patchCategory: typeof import("@/app/api/master/categories/[id]/route").PATCH;
  let postUsers: typeof import("@/app/api/master/users/route").POST;
  let patchUser: typeof import("@/app/api/master/users/[id]/route").PATCH;
  let postAssets: typeof import("@/app/api/assets/route").POST;
  let patchAsset: typeof import("@/app/api/assets/[id]/route").PATCH;
  let deleteAsset: typeof import("@/app/api/assets/[id]/route").DELETE;
  let postScanLookup: typeof import("@/app/api/scan/lookup/route").POST;
  let postDamage: typeof import("@/app/api/damage-reports/route").POST;
  let postDamageVerify: typeof import("@/app/api/damage-reports/[id]/verify/route").POST;
  let postRequest: typeof import("@/app/api/requests/route").POST;
  let postReview: typeof import("@/app/api/requests/[id]/review/route").POST;
  let postExecute: typeof import("@/app/api/requests/[id]/execute/route").POST;
  let postCancel: typeof import("@/app/api/requests/[id]/cancel/route").POST;
  let postMaint: typeof import("@/app/api/maintenance/route").POST;
  let patchMaint: typeof import("@/app/api/maintenance/[id]/route").PATCH;
  let patchAudit: typeof import("@/app/api/audit-logs/route").PATCH;
  let deleteAudit: typeof import("@/app/api/audit-logs/route").DELETE;

  beforeAll(async () => {
    await resetTestDatabase();
    prisma = (await import("@/infrastructure/db/prisma")).prisma;
    createSession = (await import("@/infrastructure/auth/session")).createSession;

    postLogin = (await import("@/app/api/auth/login/route")).POST;
    postLogout = (await import("@/app/api/auth/logout/route")).POST;
    postUnits = (await import("@/app/api/master/units/route")).POST;
    patchUnit = (await import("@/app/api/master/units/[id]/route")).PATCH;
    postLocations = (await import("@/app/api/master/locations/route")).POST;
    patchLocation = (await import("@/app/api/master/locations/[id]/route")).PATCH;
    postCategories = (await import("@/app/api/master/categories/route")).POST;
    patchCategory = (await import("@/app/api/master/categories/[id]/route")).PATCH;
    postUsers = (await import("@/app/api/master/users/route")).POST;
    patchUser = (await import("@/app/api/master/users/[id]/route")).PATCH;
    postAssets = (await import("@/app/api/assets/route")).POST;
    patchAsset = (await import("@/app/api/assets/[id]/route")).PATCH;
    deleteAsset = (await import("@/app/api/assets/[id]/route")).DELETE;
    postScanLookup = (await import("@/app/api/scan/lookup/route")).POST;
    postDamage = (await import("@/app/api/damage-reports/route")).POST;
    postDamageVerify = (await import("@/app/api/damage-reports/[id]/verify/route")).POST;
    postRequest = (await import("@/app/api/requests/route")).POST;
    postReview = (await import("@/app/api/requests/[id]/review/route")).POST;
    postExecute = (await import("@/app/api/requests/[id]/execute/route")).POST;
    postCancel = (await import("@/app/api/requests/[id]/cancel/route")).POST;
    postMaint = (await import("@/app/api/maintenance/route")).POST;
    patchMaint = (await import("@/app/api/maintenance/[id]/route")).PATCH;
    patchAudit = (await import("@/app/api/audit-logs/route")).PATCH;
    deleteAudit = (await import("@/app/api/audit-logs/route")).DELETE;

    await runDemoSeed(prisma);

    const [admin, staf, kabag, auditor] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "staf@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "kabag@demo.bankaceh.local" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "auditor@demo.bankaceh.local" } }),
    ]);

    adminToken = (await createSession(prisma, admin.id)).rawToken;
    stafToken = (await createSession(prisma, staf.id)).rawToken;
    kabagToken = (await createSession(prisma, kabag.id)).rawToken;
    auditorToken = (await createSession(prisma, auditor.id)).rawToken;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  test("EVERY mutating API route rejects evil Origin (CSRF 403), missing auth (401), and forbidden roles (403)", async () => {
    type RouteCheck = {
      name: string;
      path: string;
      method: "POST" | "PATCH";
      call: (req: Request) => Promise<Response>;
      requireAuth: boolean;
      forbiddenTokens: Array<{ role: string; token: string }>;
    };

    const idCtx = { params: Promise.resolve({ id: sampleId }) };

    const matrix: RouteCheck[] = [
      {
        name: "POST /api/auth/login",
        path: "/api/auth/login",
        method: "POST",
        call: (req) => postLogin(req),
        requireAuth: false,
        forbiddenTokens: [],
      },
      {
        name: "POST /api/auth/logout",
        path: "/api/auth/logout",
        method: "POST",
        call: (req) => postLogout(req),
        requireAuth: false, // logout with invalid CSRF must still return 403
        forbiddenTokens: [],
      },
      {
        name: "POST /api/master/units",
        path: "/api/master/units",
        method: "POST",
        call: (req) => postUnits(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "PATCH /api/master/units/[id]",
        path: `/api/master/units/${sampleId}`,
        method: "PATCH",
        call: (req) => patchUnit(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/master/locations",
        path: "/api/master/locations",
        method: "POST",
        call: (req) => postLocations(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "PATCH /api/master/locations/[id]",
        path: `/api/master/locations/${sampleId}`,
        method: "PATCH",
        call: (req) => patchLocation(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/master/categories",
        path: "/api/master/categories",
        method: "POST",
        call: (req) => postCategories(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "PATCH /api/master/categories/[id]",
        path: `/api/master/categories/${sampleId}`,
        method: "PATCH",
        call: (req) => patchCategory(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/master/users",
        path: "/api/master/users",
        method: "POST",
        call: (req) => postUsers(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "PATCH /api/master/users/[id]",
        path: `/api/master/users/${sampleId}`,
        method: "PATCH",
        call: (req) => patchUser(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/assets",
        path: "/api/assets",
        method: "POST",
        call: (req) => postAssets(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "PATCH /api/assets/[id]",
        path: `/api/assets/${sampleId}`,
        method: "PATCH",
        call: (req) => patchAsset(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/scan/lookup",
        path: "/api/scan/lookup",
        method: "POST",
        call: (req) => postScanLookup(req),
        requireAuth: true,
        forbiddenTokens: [],
      },
      {
        name: "POST /api/damage-reports",
        path: "/api/damage-reports",
        method: "POST",
        call: (req) => postDamage(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/damage-reports/[id]/verify",
        path: `/api/damage-reports/${sampleId}/verify`,
        method: "POST",
        call: (req) => postDamageVerify(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/requests",
        path: "/api/requests",
        method: "POST",
        call: (req) => postRequest(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/requests/[id]/review",
        path: `/api/requests/${sampleId}/review`,
        method: "POST",
        call: (req) => postReview(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "ADMIN_ASET", token: adminToken },
          { role: "STAF_UNIT", token: stafToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/requests/[id]/execute",
        path: `/api/requests/${sampleId}/execute`,
        method: "POST",
        call: (req) => postExecute(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/requests/[id]/cancel",
        path: `/api/requests/${sampleId}/cancel`,
        method: "POST",
        call: (req) => postCancel(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "POST /api/maintenance",
        path: "/api/maintenance",
        method: "POST",
        call: (req) => postMaint(req),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
      {
        name: "PATCH /api/maintenance/[id]",
        path: `/api/maintenance/${sampleId}`,
        method: "PATCH",
        call: (req) => patchMaint(req, idCtx),
        requireAuth: true,
        forbiddenTokens: [
          { role: "STAF_UNIT", token: stafToken },
          { role: "KEPALA_BAGIAN", token: kabagToken },
          { role: "AUDITOR", token: auditorToken },
        ],
      },
    ];

    for (const item of matrix) {
      // 1. CSRF Evil Origin check -> MUST return 403
      const csrfRes = await item.call(
        buildTestRequest(item.path, {
          method: item.method,
          cookieToken: adminToken,
          origin: "https://evil.example",
          body: {},
        })
      );
      expect(csrfRes.status).toBe(403);

      // 2. Unauthenticated check -> MUST return 401
      if (item.requireAuth) {
        const unauthRes = await item.call(
          buildTestRequest(item.path, {
            method: item.method,
            body: {},
          })
        );
        expect(unauthRes.status).toBe(401);
      }

      // 3. Forbidden Role checks -> MUST return 403
      for (const f of item.forbiddenTokens) {
        const rbacRes = await item.call(
          buildTestRequest(item.path, {
            method: item.method,
            cookieToken: f.token,
            body: {},
          })
        );
        expect(rbacRes.status).toBe(403);
      }
    }

    // 4. Hard-disabled DELETE/PATCH routes -> MUST return 405
    expect(
      (await deleteAsset(buildTestRequest(`/api/assets/${sampleId}`, { method: "DELETE", cookieToken: adminToken }))).status
    ).toBe(405);
    expect(
      (await patchAudit(buildTestRequest("/api/audit-logs", { method: "PATCH", cookieToken: adminToken }))).status
    ).toBe(405);
    expect(
      (await deleteAudit(buildTestRequest("/api/audit-logs", { method: "DELETE", cookieToken: adminToken }))).status
    ).toBe(405);
  });

  test("PostgreSQL asset_bank_app grants, append-only triggers, and SoD check constraints match design doc", async () => {
    const grants = await prisma.$queryRaw<
      Array<{ table_name: string; privilege_type: string }>
    >`
      SELECT table_name, privilege_type
      FROM information_schema.role_table_grants
      WHERE grantee = 'asset_bank_app'
        AND table_schema = 'public'
      ORDER BY table_name, privilege_type
    `;

    const byTable = new Map<string, Set<string>>();
    for (const row of grants) {
      if (!byTable.has(row.table_name)) byTable.set(row.table_name, new Set());
      byTable.get(row.table_name)!.add(row.privilege_type);
    }

    // No table may grant DELETE or TRUNCATE to asset_bank_app
    for (const [table, privs] of byTable.entries()) {
      expect(privs.has("DELETE")).toBe(false);
      expect(privs.has("TRUNCATE")).toBe(false);
      if (table === "audit_logs") {
        expect([...privs].sort()).toEqual(["INSERT", "SELECT"]);
      }
    }

    // Triggers on audit_logs
    const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
      SELECT tgname
      FROM pg_trigger
      WHERE tgrelid = 'public.audit_logs'::regclass
        AND NOT tgisinternal
    `;
    const triggerNames = triggers.map((t) => t.tgname).sort();
    expect(triggerNames).toContain("trg_audit_logs_no_update_delete");
    expect(triggerNames).toContain("trg_audit_logs_no_truncate");

    // Check constraints for SoD and strict workflow
    const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
      SELECT conname
      FROM pg_constraint
      WHERE conname IN (
        'chk_asset_requests_reviewer_not_requester',
        'chk_asset_requests_executor_not_reviewer',
        'chk_maintenance_perbaikan_requires_request'
      )
    `;
    const constraintNames = constraints.map((c) => c.conname).sort();
    expect(constraintNames).toEqual([
      "chk_asset_requests_executor_not_reviewer",
      "chk_asset_requests_reviewer_not_requester",
      "chk_maintenance_perbaikan_requires_request",
    ]);
  });

  test("Next.js security headers and production hiding of login demo hint are enforced", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(nextConfig.images?.unoptimized).toBe(true);

    const headerRules = await nextConfig.headers?.();
    expect(headerRules?.length).toBeGreaterThan(0);
    const hdrMap = new Map(headerRules![0].headers.map((h) => [h.key, h.value]));
    expect(hdrMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(hdrMap.get("X-Frame-Options")).toBe("DENY");
    expect(hdrMap.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(hdrMap.get("Permissions-Policy")).toBe("camera=(self), microphone=(), geolocation=()");

    // Verify login page strictly gates demo hint behind NODE_ENV !== "production"
    const loginPageSrc = readFileSync(
      path.join(process.cwd(), "src", "app", "login", "page.tsx"),
      "utf8"
    );
    expect(loginPageSrc).toContain('process.env.NODE_ENV !== "production"');
  });
});
