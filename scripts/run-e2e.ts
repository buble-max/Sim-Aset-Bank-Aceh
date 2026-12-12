import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { assertE2eUsesTestDatabase } from "../tests/e2e/e2e-db-guard";
import { resetTestDatabase } from "../tests/helpers/test-db";
import { runDemoSeed } from "../prisma/seed";

const E2E_PORT = process.env.E2E_PORT || "3105";
const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status >= 200 && res.status < 500) {
        return;
      }
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Next.js E2E server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function main() {
  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  const testMigrationUrl = process.env.TEST_MIGRATION_DATABASE_URL?.trim();
  const tempUploadDir = mkdtempSync(path.join(tmpdir(), "sim-aset-e2e-photos-"));

  // Build isolated E2E environment strictly pinned to asset_bank_test
  const e2eEnv: Record<string, string | undefined> = {
    ...process.env,
    USE_TEST_DB: "true",
    DATABASE_URL: testUrl,
    TEST_DATABASE_URL: testUrl,
    TEST_MIGRATION_DATABASE_URL: testMigrationUrl,
    MIGRATION_DATABASE_URL: testMigrationUrl,
    APP_URL: E2E_BASE_URL,
    E2E_BASE_URL,
    TRUST_PROXY: "false",
    NODE_ENV: "development",
    UPLOAD_DIR: tempUploadDir,
  };

  // Validate guard before touching DB or starting Next.js
  assertE2eUsesTestDatabase(e2eEnv);

  // Also ensure current process uses asset_bank_test & isolated temp UPLOAD_DIR for seeding
  process.env.USE_TEST_DB = "true";
  process.env.DATABASE_URL = testUrl;
  process.env.UPLOAD_DIR = tempUploadDir;

  console.log("[e2e] Resetting and seeding asset_bank_test (with synthetic photos)...");
  await resetTestDatabase();
  const { prisma } = await import("../src/infrastructure/db/prisma");
  await runDemoSeed(prisma, { seedSamplePhotos: true });
  await prisma.$disconnect();

  console.log(`[e2e] Starting Next.js server on ${E2E_BASE_URL} (USE_TEST_DB=true)...`);
  const isWin = process.platform === "win32";
  const server = spawn("node", ["node_modules/next/dist/bin/next", "dev", "-p", E2E_PORT, "-H", "127.0.0.1"], {
    env: e2eEnv as NodeJS.ProcessEnv,
    stdio: "pipe",
  });

  let serverLogs = "";
  server.stdout?.on("data", (d) => {
    serverLogs += d.toString();
  });
  server.stderr?.on("data", (d) => {
    serverLogs += d.toString();
  });

  try {
    await waitForServer(`${E2E_BASE_URL}/login`, 60_000);
    console.log("[e2e] Server ready. Running Playwright E2E suite...");

    const exitCode = await new Promise<number>((resolve) => {
      const child = spawn("node", ["node_modules/@playwright/test/cli.js", "test"], {
        env: e2eEnv as NodeJS.ProcessEnv,
        stdio: "inherit",
      });
      child.on("close", (code) => resolve(code ?? 1));
    });

    if (exitCode !== 0) {
      console.error("[e2e] Playwright failed. Tail of server output:\n", serverLogs.slice(-2000));
      process.exitCode = exitCode;
    }
  } catch (err) {
    console.error("[e2e] Server logs before error:\n", serverLogs.slice(-2000));
    throw err;
  } finally {
    if (isWin && server.pid) {
      spawn("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      server.kill("SIGTERM");
    }
    rmSync(tempUploadDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[e2e] Fatal error:", err);
  process.exit(1);
});
