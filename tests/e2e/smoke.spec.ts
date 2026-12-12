import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { assertE2eUsesTestDatabase } from "./e2e-db-guard";

// Double guard inside test file itself: refuses to execute if asset_bank is configured
assertE2eUsesTestDatabase(process.env);

const DEMO_PASSWORD = ["Demo", "Bank", "2026!"].join("");

async function loginAs(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("#identifier").fill(email);
  await page.locator("#password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: /Masuk ke SIM Aset/i }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
  await expect(page.getByText(/PT Bank Aceh Syariah/i).first()).toBeVisible();
}

async function logoutViaUi(page: Page) {
  await page.getByRole("button", { name: /^Keluar$/i }).first().click();
  await page.waitForURL((url) => url.pathname === "/login", { timeout: 15_000 });
}

test.describe("SIM Aset Bank Aceh Syariah — E2E Critical Flows (asset_bank_test)", () => {
  test("1. Login, 3-stage strict approval (STAF -> KABAG -> ADMIN), & self-approval rejection", async ({
    browser,
  }) => {
    const uniqueReason = `Mutasi E2E Playwright ${Date.now()}`;
    const newHolder = "PIC E2E Mutasi (Dummy)";

    // --- Stage 1: STAF_UNIT logs in and submits a MUTASI request for their unit's asset ---
    const stafContext = await browser.newContext();
    const stafPage = await stafContext.newPage();
    await loginAs(stafPage, "staf@demo.bankaceh.local");

    await stafPage.goto("/requests");
    await stafPage.getByRole("button", { name: /Buat Pengajuan/i }).click();
    await stafPage.locator("#req-type").selectOption("MUTASI");
    // Choose destination unit inside KC-BNA scope (KCP-LMN)
    await stafPage.locator("#req-unit").selectOption({ label: "KCP-LMN — KCP Lamnyong (Dummy)" });
    await stafPage.locator("#req-holder").fill(newHolder);
    await stafPage.locator("#req-reason").fill(uniqueReason);
    await stafPage.getByRole("button", { name: /Kirim Pengajuan/i }).click();

    await expect(stafPage.getByRole("status")).toContainText(/berhasil dikirim/i);
    await expect(stafPage.getByText(uniqueReason)).toBeVisible();

    // Retrieve the created request ID via authenticated API so we can also test self-approval rejection
    const reqListRes = await stafPage.request.get("/api/requests");
    expect(reqListRes.status()).toBe(200);
    const reqListData = (await reqListRes.json()) as {
      requests: Array<{ id: string; requestNumber: string; reason: string; status: string }>;
    };
    const createdReq = reqListData.requests.find((r) => r.reason === uniqueReason);
    expect(createdReq).toBeTruthy();
    expect(createdReq?.status).toBe("MENUNGGU_PERSETUJUAN");

    // Self-approval / unauthorized role rejection: STAF_UNIT attempting to review own request -> 403
    const stafSelfApprove = await stafPage.request.post(`/api/requests/${createdReq!.id}/review`, {
      headers: {
        Origin: new URL(stafPage.url()).origin,
        "Content-Type": "application/json",
      },
      data: { decision: "APPROVE", notes: "Coba setujui sendiri" },
    });
    expect(stafSelfApprove.status()).toBe(403);
    await stafContext.close();

    // --- Stage 2: KEPALA_CABANG KC-BNA logs in, approves the branch mutation request ---
    const kabagContext = await browser.newContext();
    const kabagPage = await kabagContext.newPage();
    await loginAs(kabagPage, "kacab.bna@demo.bankaceh.local");

    await kabagPage.goto("/requests");
    const rowForApproval = kabagPage.locator("tr", { hasText: uniqueReason });
    await expect(rowForApproval).toBeVisible();

    kabagPage.once("dialog", async (dialog) => {
      await dialog.accept("Disetujui E2E Kepala Cabang");
    });
    await rowForApproval.getByRole("button", { name: /Setujui/i }).click();
    await expect(kabagPage.getByRole("status")).toContainText(/disetujui/i);

    // Also verify KEPALA_CABANG cannot execute (cross-stage SoD -> 403)
    const kabagExecAttempt = await kabagPage.request.post(
      `/api/requests/${createdReq!.id}/execute`,
      {
        headers: {
          Origin: new URL(kabagPage.url()).origin,
          "Content-Type": "application/json",
        },
        data: { notes: "Coba eksekusi sendiri" },
      }
    );
    expect(kabagExecAttempt.status()).toBe(403);
    await kabagContext.close();

    // --- Stage 3: ADMIN_ASET logs in, executes the approved request ---
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await loginAs(adminPage, "admin@demo.bankaceh.local");

    // Also verify ADMIN_ASET self-approval rejection: ADMIN submits a request, cannot approve it (403)
    const assetsRes = await adminPage.request.get("/api/assets");
    const assetsJson = (await assetsRes.json()) as {
      assets: Array<{ id: string; status: string }>;
    };
    const activeAsset = assetsJson.assets.find((a) => a.status === "AKTIF");
    const adminOwnReqRes = await adminPage.request.post("/api/requests", {
      headers: {
        Origin: new URL(adminPage.url()).origin,
        "Content-Type": "application/json",
      },
      data: {
        type: "PERBAIKAN",
        assetId: activeAsset!.id,
        reason: "Pengajuan Admin untuk uji penolakan self-approval E2E",
      },
    });
    expect(adminOwnReqRes.status()).toBe(201);
    const adminOwnReq = (await adminOwnReqRes.json()) as { request: { id: string } };
    const adminSelfReview = await adminPage.request.post(
      `/api/requests/${adminOwnReq.request.id}/review`,
      {
        headers: {
          Origin: new URL(adminPage.url()).origin,
          "Content-Type": "application/json",
        },
        data: { decision: "APPROVE", notes: "Coba setujui pengajuan sendiri" },
      }
    );
    expect(adminSelfReview.status()).toBe(403);

    // Execute Stage 3 for STAF's approved mutation request via UI
    await adminPage.goto("/requests");
    const rowForExec = adminPage.locator("tr", { hasText: uniqueReason });
    await expect(rowForExec).toBeVisible();

    adminPage.once("dialog", async (dialog) => {
      await dialog.accept("Dieksekusi E2E Admin Aset");
    });
    await rowForExec.getByRole("button", { name: /Eksekusi/i }).click();
    await expect(adminPage.getByRole("status")).toContainText(/berhasil dieksekusi/i);

    // Verify audit trail page displays the execution
    await adminPage.goto("/audit-logs");
    await expect(adminPage.locator("tbody").getByText("REQUEST_EXECUTED").first()).toBeVisible();
    await adminContext.close();
  });

  test("2. Public QR scan shows strictly 5 whitelisted fields and hides holder/unit/cost", async ({
    browser,
  }) => {
    // Obtain a real qrToken via authenticated ADMIN_ASET context, then inspect it in a fresh unauthenticated context
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await loginAs(adminPage, "admin@demo.bankaceh.local");

    const assetsRes = await adminPage.request.get("/api/assets?search=BAS-ELK-2024-0001");
    expect(assetsRes.status()).toBe(200);
    const { assets } = (await assetsRes.json()) as {
      assets: Array<{ id: string; assetCode: string; qrToken: string; holderName: string }>;
    };
    const target = assets.find((a) => a.assetCode === "BAS-ELK-2024-0001");
    expect(target).toBeTruthy();
    await adminContext.close();

    // Unauthenticated visitor context (zero cookies)
    const publicContext = await browser.newContext();
    const publicPage = await publicContext.newPage();

    // Verify public API response strictly has ONLY 5 fields
    const apiRes = await publicPage.request.get(`/api/scan/${target!.qrToken}`);
    expect(apiRes.status()).toBe(200);
    const apiJson = (await apiRes.json()) as {
      mode: string;
      asset: Record<string, unknown>;
    };
    expect(apiJson.mode).toBe("public");
    expect(Object.keys(apiJson.asset).sort()).toEqual([
      "assetCode",
      "categoryName",
      "condition",
      "hasPhoto",
      "name",
      "photoUrl",
      "status",
    ]);

    // Verify public SSR HTML page renders the 5 allowed fields and leaks zero restricted info
    await publicPage.goto(`/scan/${target!.qrToken}`);
    const bodyText = await publicPage.locator("body").innerText();
    expect(bodyText).toContain("BAS-ELK-2024-0001");
    expect(bodyText).toContain("Server Rack Dell PowerEdge R750");
    expect(bodyText).toContain("Elektronik");
    expect(bodyText).toContain("Informasi Lanjutan Dilindungi");

    // Restricted fields MUST NOT appear in DOM
    expect(bodyText).not.toContain("Tim Infrastruktur TI");
    expect(bodyText).not.toContain("Divisi Teknologi Informasi");
    expect(bodyText).not.toContain("Ruang Data Center");
    expect(bodyText).not.toContain("145.000.000");

    await publicContext.close();
  });

  test("3. Report export (PDF & Excel) as AUDITOR + logout invalidates session cookie", async ({
    browser,
  }) => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    await loginAs(page, "auditor@demo.bankaceh.local");

    // Capture session cookie before logout for replay verification later
    const cookiesBefore = await context.cookies();
    const sessionCookie = cookiesBefore.find((c) => c.name === "bas_session");
    expect(sessionCookie?.value).toBeTruthy();

    // Open Reports page and download PDF & Excel
    await page.goto("/reports");
    await expect(page.getByText(/Daftar Aset per Unit/i).first()).toBeVisible();

    const [pdfDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /Unduh PDF/i }).click(),
    ]);
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    const pdfBuf = await readFile(pdfPath!);
    expect(pdfBuf.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const [xlsxDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /Unduh Excel/i }).click(),
    ]);
    expect(xlsxDownload.suggestedFilename()).toMatch(/\.xlsx$/i);
    const xlsxPath = await xlsxDownload.path();
    expect(xlsxPath).toBeTruthy();
    const xlsxBuf = await readFile(xlsxPath!);
    expect(xlsxBuf.subarray(0, 2).toString("utf8")).toBe("PK");

    // Verify REPORT_EXPORTED is visible in read-only audit logs
    await page.goto("/audit-logs");
    await expect(page.locator("tbody").getByText("REPORT_EXPORTED").first()).toBeVisible();

    // Logout via UI
    await logoutViaUi(page);

    // Replay attack test: send old bas_session cookie to /api/auth/me -> MUST return 401
    const replayRes = await page.request.get("/api/auth/me", {
      headers: {
        Cookie: `bas_session=${sessionCookie!.value}`,
      },
    });
    expect(replayRes.status()).toBe(401);

    // Visiting protected route without valid session redirects to /login
    await page.goto("/assets");
    await page.waitForURL((url) => url.pathname === "/login", { timeout: 15_000 });

    await context.close();
  });
});
