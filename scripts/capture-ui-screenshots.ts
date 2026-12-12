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
  { label: "360x640", width: 360, height: 640, includeRoleViews: false },
  { label: "1366x768", width: 1366, height: 768, includeRoleViews: true },
  { label: "1920x1080", width: 1920, height: 1080, includeRoleViews: true },
] as const;

interface PageMetric {
  viewport: string;
  slug: string;
  route: string;
  account: string;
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

async function loginAs(
  page: import("@playwright/test").Page,
  identifier: string,
  password = "DemoBank2026!"
): Promise<void> {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle", timeout: 45_000 });
  await page.fill('input[name="identifier"], #identifier', identifier);
  await page.fill('input[name="password"], #password', password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForLoadState("networkidle");
}

async function capturePage(
  page: import("@playwright/test").Page,
  url: string,
  outputPath: string,
  viewportLabel: string,
  slug: string,
  routeLabel: string,
  account: string
): Promise<PageMetric> {
  const res = await page.goto(url, { waitUntil: "networkidle", timeout: 45_000 });
  if (res && res.status() >= 400) {
    throw new Error(`HTTP ${res.status()} while capturing ${routeLabel} (${viewportLabel})`);
  }
  await page.waitForTimeout(850);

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
    account,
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

  // Clear stale production .next artifacts before starting next dev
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

        // 1. Public views (/login & /scan/[qrToken])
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
            "/login",
            "public"
          )
        );
        metrics.push(
          await capturePage(
            pubPage,
            `${BASE_URL}/scan/${samplePhotoAsset.qrToken}`,
            path.join(vpDir, "11-scan-qr-public.webp"),
            vp.label,
            "11-scan-qr-public",
            "/scan/[qrToken]",
            "public"
          )
        );
        await pubCtx.close();

        // 2. Main authenticated views as ADMIN_ASET
        const adminCtx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: 1,
        });
        const adminPage = await adminCtx.newPage();
        await loginAs(adminPage, "admin@demo.bankaceh.local");

        const authedRoutes: Array<{ slug: string; route: string; label: string }> = [
          { slug: "02-dashboard", route: "/", label: "/" },
          { slug: "03-assets", route: "/assets", label: "/assets" },
          { slug: "04-asset-detail", route: `/assets/${samplePhotoAsset.id}`, label: "/assets/[id]" },
          { slug: "05-requests", route: "/requests", label: "/requests" },
          { slug: "06-maintenance", route: "/maintenance", label: "/maintenance" },
          { slug: "07-reports", route: "/reports", label: "/reports" },
          { slug: "08-master", route: "/master", label: "/master" },
          { slug: "09-audit-logs", route: "/audit-logs", label: "/audit-logs" },
          { slug: "10-scan", route: "/scan", label: "/scan" },
        ];

        for (const item of authedRoutes) {
          console.log(`[shots] Capturing ${vp.label} ${item.label} (ADMIN_ASET)...`);
          metrics.push(
            await capturePage(
              adminPage,
              `${BASE_URL}${item.route}`,
              path.join(vpDir, `${item.slug}.webp`),
              vp.label,
              item.slug,
              item.label,
              "admin@demo.bankaceh.local"
            )
          );
        }
        await adminCtx.close();

        // 3. Role-specific desktop views (STAF_KCP KCP-LMN, KASIE_UMUM KC-BNA, ADMIN_CABANG KC-BNA)
        if (vp.includeRoleViews) {
          const roleSessions: Array<{
            account: string;
            routes: Array<{ slug: string; route: string; label: string }>;
          }> = [
            {
              account: "staf.lmn@demo.bankaceh.local",
              routes: [
                { slug: "12-requests-staf-kcp", route: "/requests", label: "/requests (STAF_KCP)" },
                { slug: "13-maintenance-staf-kcp", route: "/maintenance", label: "/maintenance (STAF_KCP)" },
              ],
            },
            {
              account: "kasie.umum.bna@demo.bankaceh.local",
              routes: [
                { slug: "14-requests-kasie-umum", route: "/requests", label: "/requests (KASIE_UMUM)" },
                { slug: "15-maintenance-kasie-umum", route: "/maintenance", label: "/maintenance (KASIE_UMUM)" },
              ],
            },
            {
              account: "admin.bna@demo.bankaceh.local",
              routes: [
                { slug: "16-assets-admin-cabang", route: "/assets", label: "/assets (ADMIN_CABANG KC-BNA)" },
              ],
            },
          ];

          for (const rs of roleSessions) {
            const ctx = await browser.newContext({
              viewport: { width: vp.width, height: vp.height },
              deviceScaleFactor: 1,
            });
            const p = await ctx.newPage();
            await loginAs(p, rs.account);
            for (const item of rs.routes) {
              console.log(`[shots] Capturing ${vp.label} ${item.label}...`);
              metrics.push(
                await capturePage(
                  p,
                  `${BASE_URL}${item.route}`,
                  path.join(vpDir, `${item.slug}.webp`),
                  vp.label,
                  item.slug,
                  item.label,
                  rs.account
                )
              );
            }
            await ctx.close();
          }
        }
      }
    } finally {
      await browser.close();
    }

    writeFileSync(
      path.join(tempStageDir, "metrics.json"),
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          sampleAssetCode: "BAS-ELK-2024-0002",
          metrics,
        },
        null,
        2
      ) + "\n"
    );

    rmSync(outRoot, { recursive: true, force: true });
    mkdirSync(outRoot, { recursive: true });
    cpSync(tempStageDir, outRoot, { recursive: true });

    const totalKb = Math.round(
      metrics.reduce((acc, m) => acc + m.fileSizeBytes, 0) / 1024
    );
    const mobileOverflow = metrics
      .filter((m) => m.viewport === "360x640" && m.hasHorizontalOverflow)
      .map((m) => `${m.route} (${m.scrollWidth}/${m.clientWidth})`);
    console.log(`[shots] Done! Captured ${metrics.length} screenshots (${totalKb} KB total) in ${outRoot}`);
    console.log(`[shots] Mobile 360x640 horizontal overflows: ${mobileOverflow.length ? mobileOverflow.join(", ") : "NONE"}`);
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
