import { SQL } from "bun";
import { PrismaClient } from "@prisma/client";
import { applyLeastPrivilegeRoles } from "../../scripts/setup-db-roles";

function assertIsTestDatabaseUrl(url: string | undefined, envName: string): string {
  if (!url) {
    throw new Error(`${envName} is required for integration tests.`);
  }
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (dbName !== "asset_bank_test") {
    throw new Error(
      `SAFETY GUARD: ${envName} must target "asset_bank_test" (got "${dbName}"). ` +
        `Never run tests against "asset_bank" because audit_logs is append-only.`
    );
  }
  return url;
}

export function getTestDbUrls(): {
  appUrl: string;
  migrationUrl: string;
  roleName: string;
  rolePassword: string;
} {
  const appUrl = assertIsTestDatabaseUrl(process.env.TEST_DATABASE_URL, "TEST_DATABASE_URL");
  const migrationUrl = assertIsTestDatabaseUrl(
    process.env.TEST_MIGRATION_DATABASE_URL,
    "TEST_MIGRATION_DATABASE_URL"
  );
  const roleName = process.env.APP_DB_ROLE_NAME || "asset_bank_app";
  const rolePassword = process.env.APP_DB_ROLE_PASSWORD || "";
  return { appUrl, migrationUrl, roleName, rolePassword };
}

export async function resetTestDatabase(): Promise<void> {
  process.env.USE_TEST_DB = "true";
  const { migrationUrl, roleName, rolePassword } = getTestDbUrls();

  const sql = new SQL({ url: migrationUrl, max: 1 });
  try {
    await sql.unsafe(`DROP SCHEMA IF EXISTS public CASCADE;`);
    await sql.unsafe(`CREATE SCHEMA public;`);
  } finally {
    await sql.close();
  }

  const proc = Bun.spawnSync(["bunx", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: migrationUrl,
      MIGRATION_DATABASE_URL: migrationUrl,
    },
    stdout: "pipe",
    stderr: "pipe",
  });

  if (proc.exitCode !== 0) {
    const stderr = new TextDecoder().decode(proc.stderr);
    const stdout = new TextDecoder().decode(proc.stdout);
    throw new Error(`prisma migrate deploy on asset_bank_test failed:\n${stdout}\n${stderr}`);
  }

  await applyLeastPrivilegeRoles({ migrationUrl, roleName, rolePassword });
}

export function createTestAppPrisma(): PrismaClient {
  const { appUrl } = getTestDbUrls();
  const sep = appUrl.includes("?") ? "&" : "?";
  return new PrismaClient({
    datasources: { db: { url: `${appUrl}${sep}connection_limit=2` } },
  });
}

export function buildTestRequest(
  path: string,
  options: {
    method?: string;
    cookieToken?: string;
    origin?: string | null;
    contentType?: string | null;
    body?: unknown;
    extraHeaders?: Record<string, string>;
  } = {}
): Request {
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const method = options.method ?? "GET";
  const headers = new Headers(options.extraHeaders);

  if (options.cookieToken) {
    headers.set("cookie", `bas_session=${encodeURIComponent(options.cookieToken)}`);
  }

  if (options.origin !== null) {
    headers.set("origin", options.origin ?? appUrl);
  }

  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    bodyStr = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    if (options.contentType !== null) {
      headers.set("content-type", options.contentType ?? "application/json");
    }
  } else if (method !== "GET" && method !== "HEAD" && options.contentType !== null) {
    headers.set("content-type", options.contentType ?? "application/json");
  }

  return new Request(`${appUrl}${path}`, {
    method,
    headers,
    body: bodyStr,
  });
}
