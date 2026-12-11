import { describe, expect, test } from "bun:test";
import { assertE2eUsesTestDatabase } from "../e2e/e2e-db-guard";

describe("E2E Database Safety Guard", () => {
  test("rejects when USE_TEST_DB is not true", () => {
    expect(() =>
      assertE2eUsesTestDatabase({
        USE_TEST_DB: "false",
        TEST_DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank_test",
        DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank_test",
      })
    ).toThrow(/USE_TEST_DB/);
  });

  test("rejects when DATABASE_URL points to asset_bank even if USE_TEST_DB=true", () => {
    expect(() =>
      assertE2eUsesTestDatabase({
        USE_TEST_DB: "true",
        TEST_DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank_test",
        DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank",
      })
    ).toThrow(/asset_bank/);
  });

  test("rejects when TEST_DATABASE_URL points to asset_bank or another DB", () => {
    expect(() =>
      assertE2eUsesTestDatabase({
        USE_TEST_DB: "true",
        TEST_DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank",
        DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank_test",
      })
    ).toThrow(/asset_bank_test/);
  });

  test("rejects when TEST_MIGRATION_DATABASE_URL points to asset_bank", () => {
    expect(() =>
      assertE2eUsesTestDatabase({
        USE_TEST_DB: "true",
        TEST_DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank_test",
        DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/asset_bank_test",
        TEST_MIGRATION_DATABASE_URL: "postgresql://owner:pass@127.0.0.1:5432/asset_bank",
      })
    ).toThrow(/TEST_MIGRATION_DATABASE_URL/);
  });

  test("accepts valid asset_bank_test configuration", () => {
    const result = assertE2eUsesTestDatabase({
      USE_TEST_DB: "true",
      TEST_DATABASE_URL: "postgresql://app:pass@127.0.0.1:5432/asset_bank_test",
      DATABASE_URL: "postgresql://app:pass@127.0.0.1:5432/asset_bank_test",
      TEST_MIGRATION_DATABASE_URL: "postgresql://owner:pass@127.0.0.1:5432/asset_bank_test",
    });
    expect(result.testDatabaseUrl).toContain("asset_bank_test");
  });
});
