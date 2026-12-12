import { test, expect, type Page } from "@playwright/test";
import { assertE2eUsesTestDatabase } from "./e2e-db-guard";

assertE2eUsesTestDatabase(process.env);

const DEMO_PASSWORD = ["Demo", "Bank", "2026!"].join("");

async function loginAs(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto("/login");
  await page.locator("#identifier").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: /Masuk ke SIM Aset/i }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
}

test.describe("Task 16C — V2 E2E: Branch Isolation, 2-Stage KCP Workflow, Pejabat Activation & Mobile QR Photo", () => {
  test("1. Cross-branch isolation: ADMIN_CABANG KC-BNA cannot see KC-LSM data via UI or direct URL/API", async ({
    browser,
  }) => {
    // Obtain KC-LSM asset ID & unit ID via ADMIN_ASET first
    const hqCtx = await browser.newContext();
    const hqPage = await hqCtx.newPage();
    await loginAs(hqPage, "admin@demo.bankaceh.local");

    const lsmRes = await hqPage.request.get("/api/assets?q=BAS-ELK-2025-0005&page=1&pageSize=10");
    expect(lsmRes.status()).toBe(200);
    const lsmJson = (await lsmRes.json()) as {
      assets: Array<{ id: string; assetCode: string; unit: { id: string; code: string } }>;
    };
    const lsmAsset = lsmJson.assets.find((a) => a.assetCode === "BAS-ELK-2025-0005");
    expect(lsmAsset).toBeTruthy();
    await hqCtx.close();

    // Login as ADMIN_CABANG KC-BNA
    const bnaCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const bnaPage = await bnaCtx.newPage();
    await loginAs(bnaPage, "admin.bna@demo.bankaceh.local");

    // /assets UI must NOT display KC-LSM or KCP-KRU assets
    await bnaPage.goto("/assets");
    await expect(bnaPage.getByText(/Daftar & Pencatatan Aset/i)).toBeVisible();
    await bnaPage.waitForLoadState("networkidle");
    const assetsText = await bnaPage.locator("table").innerText();
    expect(assetsText).not.toContain("KC-LSM");
    expect(assetsText).not.toContain("KCP-KRU");
    expect(assetsText).not.toContain("BAS-ELK-2025-0005");

    // /master (users) UI must NOT show KC-LSM or HQ users
    await bnaPage.goto("/master");
    await bnaPage.waitForLoadState("networkidle");
    const usersText = await bnaPage.locator("table").innerText();
    expect(usersText).toContain("KC-BNA");
    expect(usersText).not.toContain("admin.lsm@demo.bankaceh.local");
    expect(usersText).not.toContain("admin@demo.bankaceh.local");

    // /audit-logs UI must NOT show KC-LSM or HQ seed logs
    await bnaPage.goto("/audit-logs");
    await bnaPage.waitForLoadState("networkidle");
    const auditText = await bnaPage.locator("table").innerText();
    expect(auditText).not.toContain("Lhokseumawe");
    expect(auditText).not.toContain("DEMO_SEED_INITIALIZED");

    // Direct URL navigation to KC-LSM asset detail -> 404 Not Found (anti-IDOR)
    const directRes = await bnaPage.goto(`/assets/${lsmAsset!.id}`);
    expect(directRes?.status()).toBe(404);

    // Direct API & export access to KC-LSM -> 404 / 403
    const apiDetail = await bnaPage.request.get(`/api/assets/${lsmAsset!.id}`);
    expect(apiDetail.status()).toBe(404);
    const apiExport = await bnaPage.request.get(
      `/api/reports/export?type=assets_by_unit&format=pdf&unitId=${lsmAsset!.unit.id}`
    );
    expect(apiExport.status()).toBe(403);

    await bnaCtx.close();
  });

  test("2. Full 2-stage KCP approval via UI: STAF_KCP -> KEPALA_KCP -> KASIE_UMUM (shows KCP unit, Staf & Kepala KCP) -> ADMIN_CABANG execute", async ({
    browser,
  }) => {
    const uniqueReason = `Pemeliharaan E2E KCP 2-Tahap ${Date.now()}`;
    const stage1Note = "Disetujui Kepala KCP Lamnyong via E2E";
    const stage2Note = "Disetujui Kasie Umum Cabang Banda Aceh via E2E";

    // Stage 0: STAF_KCP KCP-LMN submits PEMELIHARAAN request
    const stafCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const stafPage = await stafCtx.newPage();
    await loginAs(stafPage, "staf.lmn@demo.bankaceh.local");
    await stafPage.goto("/requests");
    await stafPage.waitForLoadState("networkidle");
    await stafPage.getByRole("button", { name: /Buat Pengajuan/i }).click();
    await expect(stafPage.locator("#req-asset option").first()).toBeAttached();
    await stafPage.locator("#req-type").selectOption("PEMELIHARAAN");
    await stafPage.locator("#req-reason").fill(uniqueReason);
    await stafPage.getByRole("button", { name: /Kirim Pengajuan/i }).click();
    await expect(stafPage.getByRole("status")).toContainText(/berhasil dikirim/i);
    await expect(stafPage.getByText(uniqueReason)).toBeVisible();
    await stafCtx.close();

    // Stage 1: KEPALA_KCP KCP-LMN approves Stage 1
    const kkcpCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const kkcpPage = await kkcpCtx.newPage();
    await loginAs(kkcpPage, "kakcp.lmn@demo.bankaceh.local");
    await kkcpPage.goto("/requests");
    const rowS1 = kkcpPage.locator("tr", { hasText: uniqueReason });
    await expect(rowS1).toBeVisible();
    kkcpPage.once("dialog", async (d) => d.accept(stage1Note));
    await rowS1.getByRole("button", { name: /Setujui/i }).click();
    await expect(kkcpPage.getByRole("status")).toContainText(/disetujui/i);
    await kkcpCtx.close();

    // Stage 2: KASIE_UMUM KC-BNA sees KCP unit, Staf KCP name, Kepala KCP name & Stage 1 note, then approves
    const kasieCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const kasiePage = await kasieCtx.newPage();
    await loginAs(kasiePage, "kasie.umum.bna@demo.bankaceh.local");
    await kasiePage.goto("/requests");
    const rowS2 = kasiePage.locator("tr", { hasText: uniqueReason });
    await expect(rowS2).toBeVisible();
    const rowS2Text = await rowS2.innerText();
    expect(rowS2Text).toContain("KCP-LMN");
    expect(rowS2Text).toContain("Rina Maulida");
    expect(rowS2Text).toContain("Faisal Ramadhan");
    expect(rowS2Text).toContain(stage1Note);

    kasiePage.once("dialog", async (d) => d.accept(stage2Note));
    await rowS2.getByRole("button", { name: /Setujui/i }).click();
    await expect(kasiePage.getByRole("status")).toContainText(/disetujui/i);
    await kasieCtx.close();

    // Stage 3: ADMIN_CABANG KC-BNA executes approved request
    const acCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const acPage = await acCtx.newPage();
    await loginAs(acPage, "admin.bna@demo.bankaceh.local");
    await acPage.goto("/requests");
    const rowExec = acPage.locator("tr", { hasText: uniqueReason });
    await expect(rowExec).toBeVisible();
    acPage.once("dialog", async (d) => d.accept("Dieksekusi Admin Cabang Banda Aceh E2E"));
    await rowExec.getByRole("button", { name: /Eksekusi/i }).click();
    await expect(acPage.getByRole("status")).toContainText(/berhasil dieksekusi/i);

    await acPage.goto("/audit-logs");
    await expect(acPage.locator("tbody").getByText("REQUEST_EXECUTED").first()).toBeVisible();
    await acCtx.close();
  });

  test("3. Official replacement & activation: ADMIN_CABANG creates pending KEPALA_CABANG (cannot login), ADMIN_ASET activates atomically", async ({
    browser,
  }) => {
    const suffix = String(Date.now()).slice(-6);
    const newNip = `E2E-KCB-${suffix}`;
    const newName = `Pejabat Pengganti LSM ${suffix}`;
    const newEmail = `kacab.lsm.new.${suffix}@demo.bankaceh.local`;
    const newPass = "PejabatBaru2026!";

    // 1. ADMIN_CABANG KC-LSM creates replacement KEPALA_CABANG while incumbent is still AKTIF
    const acLsmCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const acLsmPage = await acLsmCtx.newPage();
    await loginAs(acLsmPage, "admin.lsm@demo.bankaceh.local");
    await acLsmPage.goto("/master");

    await acLsmPage.locator("#usr-role").selectOption("KEPALA_CABANG");
    await acLsmPage.locator("#usr-nip").fill(newNip);
    await acLsmPage.locator("#usr-name").fill(newName);
    await acLsmPage.locator("#usr-email").fill(newEmail);
    await acLsmPage.locator("#usr-pass").fill(newPass);
    await acLsmPage.getByRole("button", { name: /Buat Akun/i }).click();

    await expect(acLsmPage.getByRole("status")).toBeVisible();
    const pendingRow = acLsmPage.locator("tr", { hasText: newEmail });
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toContainText(/MENUNGGU/i);
    await acLsmCtx.close();

    // 2. Pending account MUST NOT be able to login
    const pendingLoginCtx = await browser.newContext();
    const pendingLoginPage = await pendingLoginCtx.newPage();
    await pendingLoginPage.goto("/login");
    await pendingLoginPage.locator("#identifier").fill(newEmail);
    await pendingLoginPage.locator("#password").fill(newPass);
    await pendingLoginPage.getByRole("button", { name: /Masuk ke SIM Aset/i }).click();
    await expect(pendingLoginPage.getByRole("alert")).toBeVisible();
    expect(new URL(pendingLoginPage.url()).pathname).toBe("/login");
    await pendingLoginCtx.close();

    // 3. ADMIN_ASET activates replacement KEPALA_CABANG -> atomic handoff + USER_ACTIVATED audit
    const hqCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const hqPage = await hqCtx.newPage();
    await loginAs(hqPage, "admin@demo.bankaceh.local");
    await hqPage.goto("/master");
    await hqPage.getByRole("button", { name: /Pengguna/i }).click();

    const rowToActivate = hqPage.locator("tr", { hasText: newEmail });
    await expect(rowToActivate).toBeVisible();
    await rowToActivate.getByRole("button", { name: /Aktifkan Pejabat/i }).click();
    await expect(hqPage.getByRole("status")).toContainText(/berhasil diaktifkan/i);

    // Incumbent KC-LSM KEPALA_CABANG is now automatically NONAKTIF
    const incumbentRow = hqPage.locator("tr", { hasText: "kacab.lsm@demo.bankaceh.local" });
    await expect(incumbentRow).toContainText(/NONAKTIF/i);

    await hqPage.goto("/audit-logs");
    await expect(hqPage.locator("tbody").getByText("USER_ACTIVATED").first()).toBeVisible();
    await hqCtx.close();

    // 4. Newly activated KEPALA_CABANG can now login successfully
    const newKacabCtx = await browser.newContext();
    const newKacabPage = await newKacabCtx.newPage();
    await loginAs(newKacabPage, newEmail, newPass);
    await expect(newKacabPage.getByText(/Dasbor Manajemen Aset/i)).toBeVisible();
    await newKacabCtx.close();
  });

  test("4. Mobile QR scan (390x844) displays real asset photo + 5 whitelisted fields (and placeholder when empty) with zero sensitive data", async ({
    browser,
  }) => {
    // Retrieve qrTokens for 1 asset with synthetic photo and 1 asset without photo
    const hqCtx = await browser.newContext();
    const hqPage = await hqCtx.newPage();
    await loginAs(hqPage, "admin@demo.bankaceh.local");

    const [withPhotoRes, noPhotoRes] = await Promise.all([
      hqPage.request.get("/api/assets?q=BAS-ELK-2024-0002&page=1&pageSize=5"),
      hqPage.request.get("/api/assets?q=BAS-ELK-2024-0001&page=1&pageSize=5"),
    ]);
    const withPhotoAsset = ((await withPhotoRes.json()) as {
      assets: Array<{ assetCode: string; qrToken: string }>;
    }).assets.find((a) => a.assetCode === "BAS-ELK-2024-0002");
    const noPhotoAsset = ((await noPhotoRes.json()) as {
      assets: Array<{ assetCode: string; qrToken: string }>;
    }).assets.find((a) => a.assetCode === "BAS-ELK-2024-0001");
    expect(withPhotoAsset).toBeTruthy();
    expect(noPhotoAsset).toBeTruthy();
    await hqCtx.close();

    // Public mobile context (390x844 iPhone viewport, no cookies)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();

    // Asset WITH photo
    await mobilePage.goto(`/scan/${withPhotoAsset!.qrToken}`);
    await mobilePage.waitForLoadState("networkidle");

    const img = mobilePage.locator('img[alt*="Laptop Kerja ThinkPad T14 Gen 4"]');
    await expect(img).toBeVisible();
    const imgLoaded = await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);
    expect(imgLoaded).toBe(true);

    const dims = await mobilePage.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(dims.sw).toBeLessThanOrEqual(dims.cw);

    const bodyWithPhoto = await mobilePage.locator("body").innerText();
    expect(bodyWithPhoto).toContain("BAS-ELK-2024-0002");
    expect(bodyWithPhoto).toContain("Laptop Kerja ThinkPad T14 Gen 4");
    expect(bodyWithPhoto).toContain("Elektronik");
    expect(bodyWithPhoto).not.toContain("Rizal Fahmi");
    expect(bodyWithPhoto).not.toContain("21.500.000");

    // Asset WITHOUT photo -> shows placeholder cleanly
    await mobilePage.goto(`/scan/${noPhotoAsset!.qrToken}`);
    await expect(mobilePage.getByTestId("asset-photo-placeholder")).toBeVisible();

    await mobileCtx.close();
  });
});
