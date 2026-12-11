export interface ValidatedE2eDbConfig {
  testDatabaseUrl: string;
  testMigrationDatabaseUrl?: string;
}

function extractDbName(rawUrl: string, varName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`E2E diblokir: ${varName} bukan URL PostgreSQL yang valid.`);
  }
  const dbName = parsed.pathname.replace(/^\//, "").trim();
  if (!dbName) {
    throw new Error(`E2E diblokir: ${varName} tidak mencantumkan nama database.`);
  }
  return dbName;
}

/**
 * Hard safety guard ensuring Playwright E2E tests NEVER run against the
 * operational `asset_bank` database (only `asset_bank_test` with USE_TEST_DB=true).
 */
export function assertE2eUsesTestDatabase(
  env: Record<string, string | undefined>
): ValidatedE2eDbConfig {
  if (env.USE_TEST_DB !== "true") {
    throw new Error(
      "E2E diblokir: USE_TEST_DB harus bernilai 'true' agar E2E hanya memakai asset_bank_test."
    );
  }

  const testUrl = env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    throw new Error(
      "E2E diblokir: TEST_DATABASE_URL belum diatur (wajib menunjuk ke asset_bank_test)."
    );
  }

  const testDbName = extractDbName(testUrl, "TEST_DATABASE_URL");
  if (testDbName !== "asset_bank_test") {
    throw new Error(
      `E2E diblokir: TEST_DATABASE_URL menunjuk ke '${testDbName}', wajib 'asset_bank_test'.`
    );
  }

  const appUrl = env.DATABASE_URL?.trim();
  if (appUrl) {
    const appDbName = extractDbName(appUrl, "DATABASE_URL");
    if (appDbName === "asset_bank" || appDbName !== "asset_bank_test") {
      throw new Error(
        `E2E diblokir: DATABASE_URL menunjuk ke '${appDbName}'. E2E dilarang menyentuh 'asset_bank'; gunakan 'asset_bank_test'.`
      );
    }
  }

  const migUrl = env.TEST_MIGRATION_DATABASE_URL?.trim();
  if (migUrl) {
    const migDbName = extractDbName(migUrl, "TEST_MIGRATION_DATABASE_URL");
    if (migDbName !== "asset_bank_test") {
      throw new Error(
        `E2E diblokir: TEST_MIGRATION_DATABASE_URL menunjuk ke '${migDbName}', wajib 'asset_bank_test'.`
      );
    }
  }

  return {
    testDatabaseUrl: testUrl,
    testMigrationDatabaseUrl: migUrl,
  };
}
