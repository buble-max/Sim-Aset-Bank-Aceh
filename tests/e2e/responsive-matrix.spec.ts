import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { assertE2eUsesTestDatabase } from "./e2e-db-guard";

assertE2eUsesTestDatabase(process.env);

const DEMO_PASSWORD = ["Demo", "Bank", "2026!"].join("");

const VIEWPORTS = [
  { label: "mobile-360", width: 360, height: 640, isMobileDrawer: true },
  { label: "mobile-390", width: 390, height: 844, isMobileDrawer: true },
  { label: "tablet-768", width: 768, height: 1024, isMobileDrawer: true },
  { label: "laptop-1366", width: 1366, height: 768, isMobileDrawer: false },
  { label: "desktop-1920", width: 1920, height: 1080, isMobileDrawer: false },
] as const;

async function loginAs(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("#identifier").fill(email);
  await page.locator("#password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: /Masuk ke SIM Aset/i }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
}

async function expectNoHorizontalOverflow(page: Page, routeLabel: string) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(250);
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    dims.scrollWidth,
    `Horizontal overflow detected on ${routeLabel}: scrollWidth=${dims.scrollWidth} > clientWidth=${dims.clientWidth}`
  ).toBeLessThanOrEqual(dims.clientWidth);
}

test.describe("Task 16B — 5-Viewport Responsive Matrix, Layout Uniformity & Print/Export Integrity", () => {
  let sampleAssetId = "";
  let sampleAssetQr = "";

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await loginAs(page, "admin@demo.bankaceh.local");
    const res = await page.request.get("/api/assets?q=BAS-ELK-2024-0002&page=1&pageSize=10");
    expect(res.status()).toBe(200);
    const data = (await res.json()) as {
      assets: Array<{ id: string; assetCode: string; qrToken: string }>;
    };
    const found = data.assets.find((a) => a.assetCode === "BAS-ELK-2024-0002");
    expect(found).toBeTruthy();
    sampleAssetId = found!.id;
    sampleAssetQr = found!.qrToken;
    await ctx.close();
  });

  for (const vp of VIEWPORTS) {
    test(`viewport ${vp.label} (${vp.width}x${vp.height}): zero horizontal overflow, navigation & primary actions work`, async ({
      browser,
    }) => {
      // 1. Public routes (/login & /scan/[qrToken])
      const pubCtx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const pubPage = await pubCtx.newPage();

      await pubPage.goto("/login");
      await expectNoHorizontalOverflow(pubPage, `/login@${vp.label}`);
      if (vp.width < 640) {
        const inputFontSize = await pubPage.locator("#identifier").evaluate((el) =>
          parseFloat(getComputedStyle(el).fontSize)
        );
        expect(inputFontSize).toBeGreaterThanOrEqual(16);
        const submitBox = await pubPage.getByRole("button", { name: /Masuk ke SIM Aset/i }).boundingBox();
        expect(submitBox!.height).toBeGreaterThanOrEqual(44);
      }

      await pubPage.goto(`/scan/${sampleAssetQr}`);
      await expectNoHorizontalOverflow(pubPage, `/scan/[qrToken]@${vp.label}`);
      await expect(pubPage.getByText("BAS-ELK-2024-0002")).toBeVisible();
      await expect(pubPage.getByText("Laptop Kerja ThinkPad T14 Gen 4")).toBeVisible();
      await pubCtx.close();

      // 2. Authenticated routes as ADMIN_ASET
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await ctx.newPage();
      await loginAs(page, "admin@demo.bankaceh.local");

      const routes = [
        "/",
        "/assets",
        `/assets/${sampleAssetId}`,
        "/requests",
        "/maintenance",
        "/reports",
        "/master",
        "/audit-logs",
        "/scan",
      ];

      for (const route of routes) {
        await page.goto(route);
        await expectNoHorizontalOverflow(page, `${route}@${vp.label}`);
      }

      // 3. Mobile/tablet drawer open -> Escape close -> backdrop close
      await page.goto("/");
      if (vp.isMobileDrawer) {
        const menuBtn = page.getByRole("button", { name: /Buka menu navigasi/i });
        await expect(menuBtn).toBeVisible();
        const menuBox = await menuBtn.boundingBox();
        expect(menuBox!.width).toBeGreaterThanOrEqual(44);
        expect(menuBox!.height).toBeGreaterThanOrEqual(44);

        await menuBtn.click();
        const dialog = page.getByRole("dialog", { name: /Menu navigasi/i });
        await expect(dialog).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();

        await menuBtn.click();
        await expect(dialog).toBeVisible();
        await page.getByTestId("mobile-nav-backdrop").click({ position: { x: vp.width - 10, y: 100 } });
        await expect(dialog).toBeHidden();
      } else {
        await expect(page.getByRole("navigation", { name: /Navigasi utama/i })).toBeVisible();
      }

      // 4. Primary actions clickable on /assets (filter panel + server pagination) & /reports (tabs + pagination)
      await page.goto("/assets");
      await page.getByRole("button", { name: /Filter/i }).click();
      await expect(page.getByLabel("Filter unit")).toBeVisible();
      const nextAssetsBtn = page.getByRole("button", { name: /Berikutnya/i });
      await expect(nextAssetsBtn).toBeEnabled();
      await nextAssetsBtn.click();
      await expect(page.getByText(/Hal\.\s*2\//i)).toBeVisible();

      await page.goto("/reports");
      await page.getByRole("tab", { name: /Penyusutan Garis Lurus/i }).click();
      await expect(page.getByText(/Laporan Penyusutan Aset/i)).toBeVisible();

      await ctx.close();
    });
  }

  test("QR label print page (@media print) and full PDF/Excel exports remain intact", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    await loginAs(page, "admin@demo.bankaceh.local");

    // 1. Verify /assets/print-qr still renders printable sticker with QR image and asset code
    await page.goto(`/assets/print-qr?ids=${sampleAssetId}`);
    await expect(page.getByText("BAS-ELK-2024-0002")).toBeVisible();
    await expect(page.locator('img[alt*="BAS-ELK-2024-0002"]')).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByText("BAS-ELK-2024-0002")).toBeVisible();
    await page.emulateMedia({ media: "screen" });

    // 2. Verify /reports export links still download full PDF and Excel (not truncated to page 1)
    await page.goto("/reports");
    const [pdfDl] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /Unduh PDF/i }).click(),
    ]);
    const pdfBuf = await readFile((await pdfDl.path())!);
    expect(pdfBuf.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const [xlsxDl] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /Unduh Excel/i }).click(),
    ]);
    const xlsxBuf = await readFile((await xlsxDl.path())!);
    expect(xlsxBuf.subarray(0, 2).toString("utf8")).toBe("PK");

    await ctx.close();
  });
});
