import { SQL } from "bun";

const OPERATIONAL_TABLES = [
  "units",
  "locations",
  "asset_categories",
  "users",
  "sessions",
  "assets",
  "asset_requests",
  "asset_mutations",
  "maintenance_records",
  "damage_reports",
] as const;

const IDENTIFIER_RE = /^[a-z_][a-z0-9_]{1,62}$/;

function parseTargetUrl(argv: string[]): string {
  const urlFlagIndex = argv.indexOf("--url");
  const explicitUrl = urlFlagIndex >= 0 ? argv[urlFlagIndex + 1] : undefined;
  const targetUrl = explicitUrl || process.env.MIGRATION_DATABASE_URL;
  if (!targetUrl) {
    throw new Error("MIGRATION_DATABASE_URL (or --url) is required.");
  }
  return targetUrl;
}

export async function applyLeastPrivilegeRoles(options: {
  migrationUrl: string;
  roleName: string;
  rolePassword: string;
}): Promise<void> {
  const { migrationUrl, roleName, rolePassword } = options;

  if (!IDENTIFIER_RE.test(roleName)) {
    throw new Error(`Invalid PostgreSQL role identifier: ${roleName}`);
  }
  if (!rolePassword || rolePassword.length < 12) {
    throw new Error("APP_DB_ROLE_PASSWORD must be at least 12 characters.");
  }

  const parsed = new URL(migrationUrl);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (!IDENTIFIER_RE.test(dbName)) {
    throw new Error(`Invalid database name: ${dbName}`);
  }

  const sql = new SQL({ url: migrationUrl, max: 1 });
  try {
    const escapedPassword = rolePassword.replace(/'/g, "''");
    await sql.unsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${roleName}') THEN
          CREATE ROLE "${roleName}" LOGIN PASSWORD '${escapedPassword}'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        ELSE
          ALTER ROLE "${roleName}" WITH LOGIN PASSWORD '${escapedPassword}'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        END IF;
      END
      $$;
    `);

    await sql.unsafe(`REVOKE CREATE ON SCHEMA public FROM PUBLIC;`);
    await sql.unsafe(`GRANT CONNECT ON DATABASE "${dbName}" TO "${roleName}";`);
    await sql.unsafe(`GRANT USAGE ON SCHEMA public TO "${roleName}";`);
    await sql.unsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "${roleName}";`);

    const opList = OPERATIONAL_TABLES.map((t) => `public."${t}"`).join(", ");
    await sql.unsafe(`GRANT SELECT, INSERT, UPDATE ON TABLE ${opList} TO "${roleName}";`);

    // Strictly append-only privileges on audit_logs (no UPDATE, DELETE, TRUNCATE)
    await sql.unsafe(`GRANT SELECT, INSERT ON TABLE public."audit_logs" TO "${roleName}";`);
    await sql.unsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${roleName}";`);
  } finally {
    await sql.close();
  }
}

if (import.meta.main) {
  const migrationUrl = parseTargetUrl(process.argv.slice(2));
  const roleName = process.env.APP_DB_ROLE_NAME || "asset_bank_app";
  const rolePassword = process.env.APP_DB_ROLE_PASSWORD || "";

  await applyLeastPrivilegeRoles({ migrationUrl, roleName, rolePassword });
  const dbName = new URL(migrationUrl).pathname.replace(/^\//, "");
  console.log(`[OK] Least-privilege role "${roleName}" configured on database "${dbName}".`);
}
