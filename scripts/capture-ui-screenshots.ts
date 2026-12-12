import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { runDemoSeed } from "../prisma/seed";
import { assertE2eUsesTestDatabase } from "../tests/e2e/e2e-db-guard";
import { resetTestDatabase } from "../tests/helpers/test-db";

const PORT = process.env.SCREENSHOT_PORT || "3106";
const BASE_URL = `http://127.0.0.1:${PORT}`;

const VIEWPORTS = [
  { label: "1366x768", width: 1366, height: 768 },
  { label: "1920x1080", width: 1920, height: 1080 },
] as const;

interface PageMetric {
  viewport: string;
  slug: string;
  route: string;
  clientWidth: number;
  scrollWidth: number;
  scrollHeight: number;
  hasHorizontalOverflow: boolean;
  fileSizeBytes: number;
}

async function waitForServer(url: string, timeoutMs = 60_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status >= 200 && res.status < 500) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Next.js server at ${url} did not become ready within ${timeoutMs}ms`);
}

function parseOutDir(): string {
  const idx = process.argv.indexOf("--out");
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.cwd(), process.argv[idx + 1]);
  }
  return path.resolve(process.cwd(), "docs/screenshots/baseline");
}

async function capturePage(
  page: import("@playwright/test").Page,
  url: string,
  outputPath: string,
  viewportLabel: string,
  slug: string,
  routeLabel: string
): Promise<PageMetric> {
  const res = await page.goto(url, { waitUntil: "networkidle", timeout: 45_000 });
  if (res && res.status() >= 400) {
    throw new Error(`HTTP ${res.status()} while capturing ${routeLabel} (${viewportLabel})`);
  }
  // Wait briefly for client fetches, charts, and web fonts to settle
  await page.waitForTimeout(900);

  const dims = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
  }));

  const rawPng = await page.screenshot({ fullPage: true, type: "png" });
  const webpBuf = await sharp(rawPng).webp({ quality: 75, effort: 4 }).toBuffer();
  writeFileSync(outputPath, webpBuf);

  return {
    viewport: viewportLabel,
    slug,
    route: routeLabel,
    clientWidth: dims.clientWidth,
    scrollWidth: dims.scrollWidth,
    scrollHeight: dims.scrollHeight,
    hasHorizontalOverflow: dims.scrollWidth > dims.clientWidth,
    fileSizeBytes: webpBuf.byteLength,
  };
}

async function main() {
  const outRoot = parseOutDir();
  const tempUploadDir = mkdtempSync(path.join(tmpdir(), "sim-aset-shots-"));
  const tempStageDir = mkdtempSync(path.join(tmpdir(), "sim-aset-stage-"));

  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  const testMigrationUrl = process.env.TEST_MIGRATION_DATABASE_URL?.trim();

  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    USE_TEST_DB: "true",
    DATABASE_URL: testUrl,
    TEST_DATABASE_URL: testUrl,
    TEST_MIGRATION_DATABASE_URL: testMigrationUrl,
    MIGRATION_DATABASE_URL: testMigrationUrl,
    APP_URL: BASE_URL,
    TRUST_PROXY: "false",
    NODE_ENV: "development",
    UPLOAD_DIR: tempUploadDir,
  };

  assertE2eUsesTestDatabase(childEnv);

  process.env.USE_TEST_DB = "true";
  process.env.DATABASE_URL = testUrl;
  process.env.UPLOAD_DIR = tempUploadDir;

  console.log("[shots] Resetting and seeding asset_bank_test (with synthetic photos)...");
  await resetTestDatabase();
  const { prisma } = await import("../src/infrastructure/db/prisma");
  await runDemoSeed(prisma, { seedSamplePhotos: true });

  const samplePhotoAsset = await prisma.asset.findUniqueOrThrow({
    where: { assetCode: "BAS-ELK-2024-0002" },
    select: { id: true, qrToken: true },
  });
  await prisma.$disconnect();

  // Clear stale production .next artifacts before starting next dev to avoid manifest race on Windows
  rmSync(path.resolve(process.cwd(), ".next"), { recursive: true, force: true });

  console.log(`[shots] Starting Next.js dev server on ${BASE_URL}...`);
  const isWin = process.platform === "win32";
  const server = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "dev", "-p", PORT, "-H", "127.0.0.1"],
    {
      env: childEnv as NodeJS.ProcessEnv,
      stdio: "pipe",
    }
  );

  let serverLogs = "";
  server.stdout?.on("data", (d) => {
    serverLogs += d.toString();
  });
  server.stderr?.on("data", (d) => {
    serverLogs += d.toString();
  });

  const metrics: PageMetric[] = [];

  try {
    await waitForServer(`${BASE_URL}/login`, 60_000);
    console.log("[shots] Server ready. Launching headless browser...");

    const browser = await chromium.launch({
      channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
      headless: true,
    });

    try {
      for (const vp of VIEWPORTS) {
        const vpDir = path.join(tempStageDir, vp.label);
        mkdirSync(vpDir, { recursive: true });

        // 1. Unauthenticated context: /login and public /scan/[qrToken]
        const pubCtx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: 1,
        });
        const pubPage = await pubCtx.newPage();

        metrics.push(
          await capturePage(
            pubPage,
            `${BASE_URL}/login`,
            path.join(vpDir, "01-login.webp"),
            vp.label,
            "01-login",
            "/login"
          )
        );
        metrics.push(
          await capturePage(
            pubPage,
            `${BASE_URL}/scan/${samplePhotoAsset.qrToken}`,
            path.join(vpDir, "11-scan-qr-public.webp"),
            vp.label,
            "11-scan-qr-public",
            "/scan/[qrToken]"
          )
        );
        await pubCtx.close();

        // 2. Authenticated context as ADMIN_ASET (fixed account for reproducible baseline vs after)
        const authCtx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: 1,
        });
        const authPage = await authCtx.newPage();

        await authPage.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
        await authPage.fill('input[name="identifier"], #identifier', "admin@demo.bankaceh.local");
        await authPage.fill('input[name="password"], #password', "DemoBank2026!");
        await Promise.all([
          authPage.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 }),
          authPage.click('button[type="submit"]'),
        ]);
        await authPage.waitForLoadState("networkidle");

        const authedRoutes: Array<{ slug: string; route: string; label: string }> = [
          { slug: "02-dashboard", route: "/", label: "/" },
          { slug: "03-assets", route: "/assets", label: "/assets" },
          {
            slug: "04-asset-detail",
            route: `/assets/${samplePhotoAsset.id}`,
            label: "/assets/[id]",
          },
          { slug: "05-requests", route: "/requests", label: "/requests" },
          { slug: "06-maintenance", route: "/maintenance", label: "/maintenance" },
          { slug: "07-reports", route: "/reports", label: "/reports" },
          { slug: "08-master", route: "/master", label: "/master" },
          { slug: "09-audit-logs", route: "/audit-logs", label: "/audit-logs" },
          { slug: "10-scan", route: "/scan", label: "/scan" },
        ];

        for (const item of authedRoutes) {
          console.log(`[shots] Capturing ${vp.label} ${item.label}...`);
          metrics.push(
            await capturePage(
              authPage,
              `${BASE_URL}${item.route}`,
              path.join(vpDir, `${item.slug}.webp`),
              vp.label,
              item.slug,
              item.label
            )
          );
        }

        await authCtx.close();
      }
    } finally {
      await browser.close();
    }

    writeFileSync(
      path.join(tempStageDir, "metrics.json"),
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          account: "admin@demo.bankaceh.local",
          sampleAssetCode: "BAS-ELK-2024-0002",
          metrics,
        },
        null,
        2
      ) + "\n"
    );

    // Copy staged outputs into workspace ONLY after all browser requests finish (avoids Next.js dev Fast Refresh)
    rmSync(outRoot, { recursive: true, force: true });
    mkdirSync(outRoot, { recursive: true });
    cpSync(tempStageDir, outRoot, { recursive: true });

    const totalKb = Math.round(
      metrics.reduce((acc, m) => acc + m.fileSizeBytes, 0) / 1024
    );
    console.log(`[shots] Done! Captured ${metrics.length} screenshots (${totalKb} KB total) in ${outRoot}`);
  } catch (err) {
    console.error("[shots] Server logs before error:\n", serverLogs.slice(-2000));
    throw err;
  } finally {
    if (isWin && server.pid) {
      spawn("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      server.kill("SIGTERM");
    }
    rmSync(tempUploadDir, { recursive: true, force: true });
    rmSync(tempStageDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[shots] Fatal error:", err);
  process.exit(1);
});
