import { describe, expect, test } from "bun:test";
import { parseEnv } from "@/infrastructure/config/env";

const VALID_DEV_ENV = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  TRUST_PROXY: "false",
  SESSION_SECRET: "a".repeat(32),
  DATABASE_URL: "postgresql://app_user:secret@127.0.0.1:5432/asset_bank",
};

describe("parseEnv", () => {
  test("parses valid development environment", () => {
    const env = parseEnv(VALID_DEV_ENV);
    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.ALLOW_DEMO_SEED).toBe(false);
    expect(env.UPLOAD_DIR).toBe("./storage/asset-photos");
  });

  test("accepts custom UPLOAD_DIR path", () => {
    const env = parseEnv({
      ...VALID_DEV_ENV,
      UPLOAD_DIR: "/var/lib/sim-aset/photos/",
    });
    expect(env.UPLOAD_DIR).toBe("/var/lib/sim-aset/photos");
  });

  test("rejects missing DATABASE_URL", () => {
    const { DATABASE_URL: _, ...missing } = VALID_DEV_ENV;
    expect(() => parseEnv(missing)).toThrow(/DATABASE_URL/);
  });

  test("rejects SESSION_SECRET shorter than 32 characters", () => {
    expect(() =>
      parseEnv({ ...VALID_DEV_ENV, SESSION_SECRET: "too-short" })
    ).toThrow(/SESSION_SECRET/);
  });

  test("rejects non-HTTPS APP_URL in production", () => {
    expect(() =>
      parseEnv({
        ...VALID_DEV_ENV,
        NODE_ENV: "production",
        APP_URL: "http://aset.example.com",
      })
    ).toThrow(/HTTPS/i);
  });

  test("accepts HTTPS APP_URL and TRUST_PROXY=true in production", () => {
    const env = parseEnv({
      ...VALID_DEV_ENV,
      NODE_ENV: "production",
      APP_URL: "https://aset.example.com/",
      TRUST_PROXY: "true",
    });
    expect(env.NODE_ENV).toBe("production");
    expect(env.APP_URL).toBe("https://aset.example.com");
    expect(env.TRUST_PROXY).toBe(true);
  });
});
