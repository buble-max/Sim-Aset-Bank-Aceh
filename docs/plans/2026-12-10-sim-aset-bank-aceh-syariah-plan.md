# Sistem Informasi Manajemen Aset PT Bank Aceh Syariah — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `subagent-driven-development` (recommended) or `executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun aplikasi web full-stack siap produksi untuk Pencatatan, Pemantauan, Persetujuan Berjenjang, dan Pelaporan Aset PT Bank Aceh Syariah di `D:\Project ibul\Project_magang\Projek` dengan database PostgreSQL `asset_bank`.

**Architecture:** Next.js App Router (TypeScript) dengan pemisahan Clean Architecture (`src/domain` murni tanpa framework, `src/application` use-case, `src/infrastructure` Prisma/auth/security/QR/export, `src/app` & `src/components` UI Tailwind + shadcn/ui). Keamanan produksi mencakup pemisahan tugas ketat (*Segregation of Duties*), sesi server-side yang bisa dicabut di PostgreSQL, trigger *append-only* pada `audit_logs`, proteksi CSRF (`Origin`/`Host`), dan rate limiting pada login & scan QR publik.

**Tech Stack:** Next.js 15 (pinned stable `15.x`, App Router, TypeScript), React 19, Tailwind CSS, shadcn/ui + Lucide React, Prisma ORM, PostgreSQL 17 (`asset_bank` & `asset_bank_test`), `zod`, `qrcode`, `html5-qrcode`, `exceljs`, `jspdf` + `jspdf-autotable`, `recharts`, `bun test`, Playwright.

**Spec:** `D:\Project ibul\Project_magang\Projek\docs\specs\2026-12-10-sim-aset-bank-aceh-syariah-design.md`

## Global Constraints

- **Database & Least-Privilege Separation:** PostgreSQL `asset_bank` (produksi/dev) dan `asset_bank_test` (khusus test integrasi & E2E — **dilarang** menjalankan test terhadap `asset_bank`). Koneksi dipisah: `MIGRATION_DATABASE_URL` (`directUrl` Prisma, pemilik skema untuk migrasi/DDL) vs `DATABASE_URL` (user aplikasi terbatas `asset_bank_app`, bukan superuser/pemilik tabel, hanya `SELECT, INSERT, UPDATE` pada tabel operasional dan hanya `SELECT, INSERT` pada `audit_logs` tanpa `UPDATE`/`DELETE`/`TRUNCATE`). Seluruh kredensial hanya di `.env` (dilarang di file ter-commit).
- **Seed Safety & Idempotency:** `prisma/seed.ts` wajib menolak berjalan bila `NODE_ENV=production` kecuali `ALLOW_DEMO_SEED=true`, dan tidak boleh menduplikasi contoh `audit_logs` saat dijalankan ulang.
- **Segregation of Duties (Workflow):** Semua `MUTASI`, `PERBAIKAN`, dan `PENGHAPUSAN` (termasuk yang diajukan `ADMIN_ASET`) wajib disetujui `KEPALA_BAGIAN` dengan `reviewerId !== requestedById` sebelum dieksekusi `ADMIN_ASET`. `ADMIN_ASET` hanya boleh langsung mengelola aset baru, master data non-privileged, dan pemeliharaan `TERJADWAL`.
- **Segregation of Duties (Users):** `ADMIN_ASET` dilarang membuat, mengaktifkan, atau mengubah peran akun menjadi `KEPALA_BAGIAN`/`AUDITOR`, serta dilarang mengubah peran/menonaktifkan akunnya sendiri. Akun `KEPALA_BAGIAN`/`AUDITOR` hanya dikelola lewat seed/CLI `scripts/manage-privileged-user.ts`.
- **Audit Append-Only:** Seluruh pengajuan, persetujuan/penolakan, eksekusi, edit aset (`ASSET_UPDATED` dengan `before`/`after`), verifikasi kerusakan, dan perubahan akun (`USER_CREATED`, `USER_ROLE_CHANGED`, `USER_DEACTIVATED`) wajib masuk `audit_logs`. Trigger PostgreSQL menolak `UPDATE`/`DELETE` (row-level) **dan `TRUNCATE` (statement-level)** pada `audit_logs`.
- **Single-Instance Rate Limiter Note:** Rate limiter berbasis memori berlaku untuk deployment satu instance (didokumentasikan di `README.md`).
- **QR Privacy & Entropy:** `qrToken` menggunakan 24-byte CSPRNG `base64url` (bukan kode aset). `/scan/[qrToken]` publik (belum login) hanya menampilkan 5 field: `assetCode`, `name`, `categoryName`, `condition`, `status` (tanpa pemegang, lokasi/unit, maupun nilai finansial).
- **Security:** CSRF `Origin`/`Host` validation + `SameSite=Lax` di semua API mutasi; rate limit login (5 gagal/15m per IP+id, 20/15m per IP) & scan publik (30/m per IP); password min 8 karakter (huruf besar, kecil, angka) + `scrypt`; sesi `HttpOnly`/`Secure` (prod) di tabel `sessions`.
- **UI/UX:** Light mode Enterprise Banking Bank Aceh Syariah (`#006B3F`, `#A16207`, `#F8FAFC`), font IBM Plex Sans + IBM Plex Mono (`tabular-nums`), 100% Lucide SVG icons (zero emoji), kontras WCAG 2.2 AA ≥ 4.5:1.
- **Data:** Seluruh data seed murni contoh (dummy), bukan data asli PT Bank Aceh Syariah.

## Review Focus

1. **Cross-origin / forged mutating API request** (missing `Origin`/`Referer` atau origin berbeda saat membawa cookie sesi) → harus ditolak `403 Forbidden` (uji di Task 4).
2. **Kebocoran data sensitif pada `/scan/[qrToken]` publik** (`holderName`, `unit`, `location`, `acquisitionCost`, `netBookValue` muncul di HTML/JSON tanpa login) → harus absen total dari respons (uji di Task 7 & Task 10).
3. **Edge-case penyusutan garis lurus** (tanggal perolehan 31 Jan ke 28/29 Feb, `asOfDate < acquisitionDate`, aset berstatus `DIHAPUSKAN`, nilai residu > 0, umur manfaat habis) → harus akurat tanpa nilai negatif (uji di Task 3).
4. **Sesi aktif milik akun yang baru dinonaktifkan atau diubah perannya** → request berikutnya dengan cookie lama harus langsung ditolak `401 Unauthorized` (uji di Task 4 & Task 5).
5. **Upaya `UPDATE`/`DELETE`/`TRUNCATE` langsung pada `audit_logs`, hak user DB terbatas, & self-approval di level DB** → trigger PostgreSQL (termasuk `BEFORE TRUNCATE`), `GRANT` terbatas, dan `CHECK` constraint harus melempar error DB (uji di Task 2 terhadap `asset_bank_test`).

---

### Task 1: Project Scaffolding, Production Env, Security Headers & Design System Tokens

**Files:**
- Create: `Projek/package.json`, `Projek/tsconfig.json`, `Projek/next.config.ts`, `Projek/.gitignore`, `Projek/.env.example`
- Create: `Projek/src/infrastructure/config/env.ts`
- Create: `Projek/src/app/globals.css`, `Projek/src/app/layout.tsx`, `Projek/src/lib/utils.ts`
- Test: `Projek/tests/unit/env.test.ts`

**Interfaces:**
- Produces:
  - `parseEnv(raw: Record<string, string | undefined>): AppEnv` (`DATABASE_URL`, `APP_URL`, `SESSION_SECRET`, `NODE_ENV`, `TRUST_PROXY`)
  - `getEnv(): AppEnv`
  - `cn(...inputs: ClassValue[]): string` in `src/lib/utils.ts`
  - CSS design tokens (`--color-brand-primary`, `--color-brand-accent`, `--color-bg-canvas`, `--color-bg-surface`, `--font-sans`, `--font-mono`)

- [x] **Step 1: Initialize Next.js 15 (stable pinned `15.x`) TypeScript + Tailwind workspace in `Projek/`**
  Scaffold Next.js 15 App Router project with TypeScript, Tailwind CSS, ESLint, `src/` directory, and `@/*` path alias. Install runtime dependencies: `@prisma/client`, `prisma`, `zod`, `lucide-react`, `qrcode`, `@types/qrcode`, `html5-qrcode`, `exceljs`, `jspdf`, `jspdf-autotable`, `recharts`, `clsx`, `tailwind-merge`, `class-variance-authority`, and `tsx`.

- [x] **Step 2: Write `.gitignore` and `.env.example` (zero real credentials)**
  Include `.env`, `.env.*`, `!.env.example`, `node_modules/`, `.next/`, `coverage/` in `.gitignore`. Document `DATABASE_URL` (user aplikasi terbatas), `MIGRATION_DATABASE_URL` (user pemilik skema), `TEST_DATABASE_URL` & `TEST_MIGRATION_DATABASE_URL` (`asset_bank_test`), `APP_URL`, `SESSION_SECRET`, `NODE_ENV`, `TRUST_PROXY`, dan `ALLOW_DEMO_SEED` di `.env.example`.

- [x] **Step 3: Write failing test for `parseEnv` in `Projek/tests/unit/env.test.ts`**
  Assert: valid dev env succeeds; missing `DATABASE_URL` throws; `SESSION_SECRET` shorter than 32 chars throws; `NODE_ENV=production` with `http://` `APP_URL` throws (must be `https://`); `TRUST_PROXY="true"` parses as boolean `true`.

- [x] **Step 4: Run test to verify failure**
  Run: `bun test tests/unit/env.test.ts` → Expected: FAIL (module not found).

- [x] **Step 5: Implement `parseEnv` & `getEnv` in `Projek/src/infrastructure/config/env.ts`**
  Use `zod` schema validating all 5 variables with exact rules above.

- [x] **Step 6: Run test to verify pass**
  Run: `bun test tests/unit/env.test.ts` → Expected: PASS.

- [x] **Step 7: Configure `next.config.ts` security headers & 3-layer design tokens in `globals.css` / `layout.tsx`**
  Add HTTP headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self)`, and `Strict-Transport-Security` when `NODE_ENV === "production"`). Load `IBM_Plex_Sans` and `IBM_Plex_Mono` via `next/font/google` in `layout.tsx`, define primitive/semantic/component tokens (`#006B3F`, `#A16207`, `#F8FAFC`, `#FFFFFF`, `#0F172A`) in `globals.css`.

- [x] **Step 8: Verify build & git commit**
  Run: `bun run typecheck` (or `npx tsc --noEmit`) → Expected: exit 0. Initialize git in `Projek/` and commit `chore: scaffold Next.js app, env config, security headers, and design tokens`.

---

### Task 2: Database `asset_bank` & `asset_bank_test`, Prisma Schema, Append-Only + Truncate Triggers, Least-Privilege DB User, Seed & Privileged User CLI

**Files:**
- Create: `Projek/prisma/schema.prisma`
- Create: `Projek/prisma/migrations/<timestamp>_init/migration.sql` (includes `CHECK` constraint on `asset_requests`, row-level `BEFORE UPDATE OR DELETE`, and statement-level `BEFORE TRUNCATE` trigger on `audit_logs`)
- Create: `Projek/prisma/setup-app-role.sql` & `Projek/scripts/setup-db-roles.ts` (least-privilege PostgreSQL user + strict `GRANT`s)
- Create: `Projek/src/infrastructure/db/prisma.ts`
- Create: `Projek/prisma/seed.ts` (refuses `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true`; idempotent without duplicating sample `audit_logs`)
- Create: `Projek/scripts/manage-privileged-user.ts`
- Create: `Projek/tests/helpers/test-db.ts` (resets `asset_bank_test` via drop + recreate + migrate + grants)
- Test: `Projek/tests/integration/db-guards.test.ts`

**Interfaces:**
- Produces:
  - `prisma: PrismaClient` singleton in `src/infrastructure/db/prisma.ts` (uses `DATABASE_URL` / `TEST_DATABASE_URL` restricted user)
  - All 11 Prisma models matching Spec Section 6 (`Unit`, `Location`, `AssetCategory`, `User`, `Session`, `Asset`, `AssetRequest`, `AssetMutation`, `MaintenanceRecord`, `DamageReport`, `AuditLog`) with `directUrl = env("MIGRATION_DATABASE_URL")`
  - `resetTestDatabase()` helper targeting ONLY `asset_bank_test`
  - CLI `bun run scripts/manage-privileged-user.ts --action create|set-role|deactivate ...` writing `USER_CREATED` / `USER_ROLE_CHANGED` / `USER_DEACTIVATED` to `audit_logs`

- [x] **Step 1: Create PostgreSQL databases `asset_bank` & `asset_bank_test`, restricted app role, and local `.env`**
  Create databases `asset_bank` and `asset_bank_test` on PostgreSQL without touching `eamis`. Write `prisma/setup-app-role.sql` & `scripts/setup-db-roles.ts` to create non-superuser/non-owner PostgreSQL user (`asset_bank_app`) and apply minimal grants (`USAGE` on `public`, `SELECT, INSERT, UPDATE` on operational tables, `SELECT, INSERT` ONLY on `audit_logs` without `UPDATE`/`DELETE`/`TRUNCATE`). Write local ignored `Projek/.env` with separated `MIGRATION_DATABASE_URL`, `DATABASE_URL` (restricted user), `TEST_MIGRATION_DATABASE_URL`, and `TEST_DATABASE_URL` (`asset_bank_test`).

- [x] **Step 2: Author `Projek/prisma/schema.prisma` with `directUrl = env("MIGRATION_DATABASE_URL")` and all 11 models**
  Ensure: `Unit.parentUnitId` self-relation; `Asset.qrToken` unique; `AssetMutation.requestId` non-null unique FK; `AuditLog.actorId` nullable FK + `actorLabel` string + `notes` + `metadata Json?`.

- [x] **Step 3: Generate initial Prisma migration and append PostgreSQL guard SQL**
  Append to migration SQL:
  1. `ALTER TABLE asset_requests ADD CONSTRAINT chk_asset_requests_reviewer_not_requester CHECK (reviewed_by_id IS NULL OR reviewed_by_id <> requested_by_id);`
  2. `CREATE OR REPLACE FUNCTION prevent_audit_logs_mutation() ...`
  3. `CREATE TRIGGER trg_audit_logs_no_update_delete BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_logs_mutation();`
  4. `CREATE TRIGGER trg_audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_logs_mutation();`
  Apply migrations to both `asset_bank` and `asset_bank_test`, then run `setup-db-roles.ts` on both databases.

- [x] **Step 4: Write `tests/helpers/test-db.ts` & integration test `Projek/tests/integration/db-guards.test.ts` (targeting `asset_bank_test` ONLY)**
  Test against `asset_bank_test`: (1) `INSERT` into `audit_logs` succeeds via restricted app user; (2) `UPDATE`, `DELETE`, and `TRUNCATE TABLE audit_logs` are rejected (both by restricted user privileges AND by PostgreSQL triggers when attempted as schema owner); (3) setting `reviewedById = requestedById` on `asset_requests` throws `chk_asset_requests_reviewer_not_requester`; (4) restricted app user cannot `DROP` tables or bypass triggers; (5) `seed` refuses `NODE_ENV=production` without `ALLOW_DEMO_SEED=true`, and running `seed` twice on `asset_bank_test` does NOT duplicate `audit_logs`.

- [x] **Step 5: Run integration test to verify DB guards pass on `asset_bank_test`**
  Run: `bun test tests/integration/db-guards.test.ts` → Expected: PASS.

- [x] **Step 6: Implement dummy-only `prisma/seed.ts` & privileged CLI `scripts/manage-privileged-user.ts`**
  Seed dummy data on `asset_bank` with production guard (`NODE_ENV=production` blocked unless `ALLOW_DEMO_SEED=true`) and idempotent audit log marker so re-running seed never duplicates audit entries. Verify running seed twice leaves `audit_logs` count identical.

- [x] **Step 7: Commit & Checkpoint Pause**
  Commit `feat(db): add Prisma schema, append-only + truncate triggers, least-privilege DB user, test DB, dummy seed, and CLI`. **STOP and report Task 1–2 summary to user before proceeding to Task 3.**

---

### Task 3: Pure Domain Modules (TDD — Zero Framework/Prisma Imports)

**Files:**
- Create: `Projek/src/domain/depreciation.ts`
- Create: `Projek/src/domain/asset-code.ts`
- Create: `Projek/src/domain/workflow.ts`
- Create: `Projek/src/domain/rbac.ts`
- Create: `Projek/src/domain/asset-diff.ts`
- Create: `Projek/src/domain/password-policy.ts`
- Test: `Projek/tests/unit/domain/*.test.ts` (6 test files)

**Interfaces:**
- Produces:
  - `calculateStraightLineDepreciation(input: DepreciationInput): DepreciationResult`
  - `formatAssetCode(categoryCode: string, year: number, sequence: number): string`
  - `formatRequestNumber(type: RequestType, year: number, sequence: number): string`
  - `validateWorkflowTransition(input: TransitionInput): TransitionDecision`
  - `canPerform(role: UserRole, permission: Permission): boolean`
  - `validateAdminUserMutation(input: AdminUserMutationInput): { allowed: true } | { allowed: false; reason: string }`
  - `computeAssetDiff(before: Record<string, unknown>, after: Record<string, unknown>): AssetDiffResult`
  - `validatePasswordPolicy(password: string): { valid: true } | { valid: false; errors: string[] }`

- [x] **Step 1: Write failing unit tests for all 6 domain modules (`tests/unit/domain/*.test.ts`)**
  Include Review Focus #3 edge cases:
  - `depreciation.test.ts`: normal mid-life asset; `acquisitionDate = 2024-01-31` & `asOfDate = 2024-02-29` (0 full anniversary months) vs `2024-03-31` (2 months); `asOfDate < acquisitionDate` (0 elapsed, NBV = cost); `disposedAt` before `asOfDate` stops depreciation at `disposedAt`; `residualValue > 0` floors NBV at `residualValue`; fully depreciated asset caps `elapsedMonths = usefulLifeYears * 12`.
  - `asset-code.test.ts`: `BAS-ELK-2026-0001`, 4-digit padding, `REQ-MUT-2026-0001`.
  - `workflow.test.ts`: `STAF_UNIT` & `ADMIN_ASET` can submit; `KEPALA_BAGIAN` can approve/reject when `reviewerId !== requestedById`; self-approval (`reviewerId === requestedById`) rejected; `ADMIN_ASET` cannot approve/reject; reject without notes rejected; only `ADMIN_ASET` executes `DISETUJUI`; cannot execute `MENUNGGU_PERSETUJUAN` or `DITOLAK`; only requester cancels `MENUNGGU_PERSETUJUAN`.
  - `rbac.test.ts`: full 4-role matrix (including `STAF_UNIT` denied `REPORT_EXPORT`, `AUDITOR` allowed `REPORT_EXPORT` & `AUDIT_VIEW` only); `validateAdminUserMutation` blocks `ADMIN_ASET` from creating/activating/promoting `KEPALA_BAGIAN` or `AUDITOR`, blocks modifying/deactivating existing `KEPALA_BAGIAN`/`AUDITOR`, blocks self role change/deactivation, allows managing `STAF_UNIT`.
  - `asset-diff.test.ts`: detects changes on `acquisitionCost`, `usefulLifeYears`, `residualValue`, `acquisitionDate`, `name`, returns empty `changedFields` when identical.
  - `password-policy.test.ts`: rejects <8 chars, missing uppercase, missing lowercase, missing digit; accepts `"BankAceh2026"`.

- [x] **Step 2: Run tests to verify all fail**
  Run: `bun test tests/unit/domain/` → Expected: FAIL.

- [x] **Step 3: Implement all 6 pure TypeScript domain modules**
  Verify zero imports from `next/*` or `@prisma/client` in `src/domain/`.

- [x] **Step 4: Run tests to verify all pass**
  Run: `bun test tests/unit/domain/` → Expected: PASS (all assertions green).

- [x] **Step 5: Commit**
  Commit `feat(domain): implement pure domain rules with TDD`.

---

### Task 4: Security Infrastructure — Auth, Revokable Sessions, CSRF Guard, Rate Limiter & `/login`

**Files:**
- Create: `Projek/src/infrastructure/auth/password.ts`
- Create: `Projek/src/infrastructure/auth/session.ts`
- Create: `Projek/src/infrastructure/security/client-ip.ts`
- Create: `Projek/src/infrastructure/security/csrf.ts`
- Create: `Projek/src/infrastructure/security/rate-limit.ts`
- Create: `Projek/src/infrastructure/security/api-guard.ts`
- Create: `Projek/src/app/api/auth/login/route.ts`
- Create: `Projek/src/app/api/auth/logout/route.ts`
- Create: `Projek/src/app/api/auth/me/route.ts`
- Create: `Projek/src/app/login/page.tsx`
- Test: `Projek/tests/unit/security.test.ts`, `Projek/tests/integration/auth-session.test.ts`

**Interfaces:**
- Consumes: `getEnv`, `prisma`, `validatePasswordPolicy`, `canPerform`
- Produces:
  - `hashPassword(plain: string): Promise<string>`, `verifyPassword(plain: string, stored: string): Promise<boolean>`
  - `createSession(userId: string, meta: SessionMeta): Promise<{ rawToken: string; expiresAt: Date }>`
  - `getCurrentUser(): Promise<AuthenticatedUser | null>` (checks active session in DB + `user.isActive === true`)
  - `revokeSession(rawToken: string): Promise<void>`, `revokeAllUserSessions(userId: string): Promise<void>`
  - `validateCsrf(request: Request): { ok: true } | { ok: false; reason: string }`
  - `checkRateLimit(bucket: string, key: string, limit: number, windowMs: number): RateLimitResult`
  - `requireAuth(request: Request, options?: GuardOptions): Promise<AuthenticatedUser>` (runs CSRF for non-GET/HEAD + session lookup + permission check)

- [x] **Step 1: Write failing unit & integration tests (`tests/unit/security.test.ts`, `tests/integration/auth-session.test.ts`)**
  Cover Review Focus #1 & #4:
  - Password `scrypt` hash/verify round-trip + wrong password returns false.
  - `validateCsrf`: rejects `POST` with mismatched `Origin`, rejects `POST` missing both `Origin` and `Referer`, rejects non-JSON `Content-Type` on JSON routes, accepts same-origin `Origin` matching `APP_URL` or `X-Forwarded-Host` when `TRUST_PROXY=true`.
  - `checkRateLimit`: blocks 6th failed login attempt within 15m with `retryAfterSeconds > 0`, blocks 31st public scan within 1m.
  - `auth-session.test.ts`: login creates DB session; logout revokes session so cookie returns `null`; deactivating user via `revokeAllUserSessions` invalidates existing cookie immediately (`401`).

- [x] **Step 2: Run tests to verify failure**
  Run: `bun test tests/unit/security.test.ts tests/integration/auth-session.test.ts` → Expected: FAIL.

- [x] **Step 3: Implement password, session, client-ip, csrf, rate-limit, api-guard, auth routes & `/login` UI**
  Apply `ui-ux-pro-max` & `ui-styling`: clean PT Bank Aceh Syariah login page (`#006B3F` brand header, email/NIP + password inputs with visible labels, accessible error messages, `aria-live`, no emoji icons, optional non-production dummy account hint box hidden when `NODE_ENV=production`). Log `USER_LOGIN` and `USER_LOGOUT` to `audit_logs`.

- [x] **Step 4: Run tests to verify pass**
  Run: `bun test tests/unit/security.test.ts tests/integration/auth-session.test.ts` → Expected: PASS.

- [x] **Step 5: Commit**
  Commit `feat(security): add scrypt auth, revokable sessions, CSRF guard, rate limiting, and login page`.

---

### Task 5: App Shell, Master Data APIs & SoD-Guarded User Management (`/master`)

**Files:**
- Create: `Projek/src/components/layout/app-shell.tsx`, `Projek/src/components/ui/*` (Button, Badge, Card, Dialog, Input, Select, Table, Tabs)
- Create: `Projek/src/app/api/lookups/route.ts`
- Create: `Projek/src/app/api/master/units/route.ts`, `Projek/src/app/api/master/units/[id]/route.ts`
- Create: `Projek/src/app/api/master/locations/route.ts`, `Projek/src/app/api/master/locations/[id]/route.ts`
- Create: `Projek/src/app/api/master/categories/route.ts`, `Projek/src/app/api/master/categories/[id]/route.ts`
- Create: `Projek/src/app/api/master/users/route.ts`, `Projek/src/app/api/master/users/[id]/route.ts`
- Create: `Projek/src/app/(protected)/layout.tsx`, `Projek/src/app/(protected)/master/page.tsx`
- Test: `Projek/tests/integration/master-users-sod.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `validateAdminUserMutation`, `validatePasswordPolicy`, `hashPassword`, `revokeAllUserSessions`, `prisma`
- Produces:
  - `GET /api/lookups` (units + parent hierarchy, locations, categories — zero user data)
  - Full `/api/master/*` endpoints guarded by `ADMIN_ASET` + SoD user rules
  - Reusable App Shell & UI primitives in `src/components/ui/`

- [x] **Step 1: Write failing integration test `tests/integration/master-users-sod.test.ts`**
  Verify: (1) `STAF_UNIT` gets `403` on `/api/master/users` but `200` on `/api/lookups` (without any user fields); (2) `ADMIN_ASET` creating `STAF_UNIT` succeeds and writes `USER_CREATED` to `audit_logs`; (3) `ADMIN_ASET` creating `KEPALA_BAGIAN` or `AUDITOR` returns `403`; (4) `ADMIN_ASET` promoting `STAF_UNIT` to `KEPALA_BAGIAN` returns `403`; (5) `ADMIN_ASET` modifying own role returns `403`; (6) `ADMIN_ASET` deactivating `STAF_UNIT` writes `USER_DEACTIVATED` and revokes active sessions.

- [x] **Step 2: Run test to verify failure**
  Run: `bun test tests/integration/master-users-sod.test.ts` → Expected: FAIL.

- [x] **Step 3: Implement shared UI primitives, App Shell, lookup & master APIs, and `/master` page**
  Sidebar displays only routes permitted for active role; mobile drawer with ≥44px touch targets; `/master` has 4 tabs (Unit/Cabang with parent selector, Lokasi, Kategori, Pengguna with role locked to `STAF_UNIT` on create and clear notice that `KEPALA_BAGIAN`/`AUDITOR` accounts are managed via system CLI).

- [x] **Step 4: Run test to verify pass**
  Run: `bun test tests/integration/master-users-sod.test.ts` → Expected: PASS.

- [x] **Step 5: Commit**
  Commit `feat(master): add App Shell, lookup API, master CRUD, and SoD-guarded user management`.

---

### Task 6: Asset Management, QR Token/Sticker Printing & Audited Edit (`/assets`, `/assets/[id]`)

**Files:**
- Create: `Projek/src/infrastructure/qr/qr-service.ts`
- Create: `Projek/src/application/assets/asset-service.ts`
- Create: `Projek/src/app/api/assets/route.ts`, `Projek/src/app/api/assets/[id]/route.ts`, `Projek/src/app/api/assets/[id]/qr/route.ts`
- Create: `Projek/src/app/(protected)/assets/page.tsx`, `Projek/src/app/(protected)/assets/[id]/page.tsx`, `Projek/src/app/(protected)/assets/print-qr/page.tsx`
- Test: `Projek/tests/integration/assets-audit.test.ts`

**Interfaces:**
- Consumes: `formatAssetCode`, `calculateStraightLineDepreciation`, `computeAssetDiff`, `requireAuth`, `prisma`, `getEnv`
- Produces:
  - `generateQrToken(): string` (24-byte CSPRNG `base64url`), `generateQrDataUrl(qrToken: string): Promise<string>`
  - `createAsset`, `updateAssetNonMutation`, `listAssets`, `getAssetDetail` in `src/application/assets/asset-service.ts`

- [x] **Step 1: Write failing integration test `tests/integration/assets-audit.test.ts`**
  Verify: (1) creating asset generates `BAS-<CAT>-<YEAR>-<SEQ4>` + 32-char random `qrToken` (not containing assetCode) + `ASSET_CREATED` audit log; (2) editing `acquisitionCost`, `usefulLifeYears`, `residualValue`, `acquisitionDate` writes `ASSET_UPDATED` in `audit_logs` with exact `metadata.before` and `metadata.after`; (3) attempting to pass `unitId`, `locationId`, `holderName`, or `status: "DIHAPUSKAN"` in `PATCH /api/assets/[id]` is rejected with `400`/`403` (must use workflow); (4) `DELETE /api/assets/[id]` returns `405 Method Not Allowed`; (5) `STAF_UNIT` list/detail is strictly scoped to own unit (and child divisions if assigned to parent office).

- [x] **Step 2: Run test to verify failure**
  Run: `bun test tests/integration/assets-audit.test.ts` → Expected: FAIL.

- [x] **Step 3: Implement QR service, asset service, API routes, and UI pages (`/assets`, `/assets/[id]`, `/assets/print-qr`)**
  Include printable `@media print` sticker layout (PT Bank Aceh Syariah branding, QR SVG/PNG, `BAS-...` code, asset name, unit/location), straight-line depreciation summary card on `/assets/[id]`, and tabs for Mutation History, Maintenance, and Damage Reports.

- [x] **Step 4: Run test to verify pass**
  Run: `bun test tests/integration/assets-audit.test.ts` → Expected: PASS.

- [x] **Step 5: Commit**
  Commit `feat(assets): add asset CRUD with auto-code, CSPRNG QR labels, and before/after edit audit`.

---

### Task 7: Mobile QR Scan (`/scan/[qrToken]`) & In-App Camera Scanner (`/scan`)

**Files:**
- Create: `Projek/src/application/scan/scan-service.ts`
- Create: `Projek/src/app/api/scan/[qrToken]/route.ts`, `Projek/src/app/api/scan/lookup/route.ts`
- Create: `Projek/src/app/scan/[qrToken]/page.tsx`
- Create: `Projek/src/app/scan/page.tsx`, `Projek/src/components/scan/qr-camera-scanner.tsx`
- Test: `Projek/tests/integration/scan-privacy.test.ts`

**Interfaces:**
- Consumes: `getCurrentUser`, `checkRateLimit`, `getClientIp`, `calculateStraightLineDepreciation`, `prisma`
- Produces:
  - `getPublicAssetSummaryByToken(qrToken: string): Promise<PublicAssetScanDto | null>` (strictly 5 fields: `assetCode`, `name`, `categoryName`, `condition`, `status`)
  - `getAuthenticatedAssetScan(qrToken: string, user: AuthenticatedUser)`
  - `/scan` in-app camera scanner (`html5-qrcode`) + authenticated manual code lookup (`BAS-...`)

- [x] **Step 1: Write failing integration test `tests/integration/scan-privacy.test.ts`**
  Cover Review Focus #2:
  - Unauthenticated `GET /api/scan/[qrToken]` returns ONLY `{ assetCode, name, categoryName, condition, status }` — assert keys do NOT include `holderName`, `unit`, `unitId`, `location`, `locationId`, `acquisitionCost`, `netBookValue`, `maintenance`.
  - Authenticated `GET /api/scan/[qrToken]` returns full details scoped to role.
  - Unauthenticated `POST /api/scan/lookup` (manual asset code) returns `401 Unauthorized`; authenticated returns matching asset redirect/details (unit-scoped for `STAF_UNIT`).
  - Exceeding 30 requests/min on public scan returns `429 Too Many Requests`.

- [x] **Step 2: Run test to verify failure**
  Run: `bun test tests/integration/scan-privacy.test.ts` → Expected: FAIL.

- [x] **Step 3: Implement `scan-service.ts`, scan APIs, `/scan/[qrToken]` SSR page, and `/scan` in-app scanner**
  Ensure SSR page `/scan/[qrToken]` never serializes sensitive fields into RSC props when unauthenticated. `/scan` handles camera permission denied / non-HTTPS gracefully with clear guidance and manual `BAS-...` input fallback (for logged-in users).

- [x] **Step 4: Run test to verify pass**
  Run: `bun test tests/integration/scan-privacy.test.ts` → Expected: PASS.

- [x] **Step 5: Commit**
  Commit `feat(scan): add privacy-preserving public QR scan page and in-app camera/manual scanner`.

---

### Task 8: Damage Reports, Strict 3-Stage Approval Workflow & Maintenance (`/requests`, `/maintenance`)

**Files:**
- Create: `Projek/src/application/damage-reports/damage-report-service.ts`
- Create: `Projek/src/application/requests/request-service.ts`
- Create: `Projek/src/application/maintenance/maintenance-service.ts`
- Create: `Projek/src/app/api/damage-reports/route.ts`, `Projek/src/app/api/damage-reports/[id]/verify/route.ts`
- Create: `Projek/src/app/api/requests/route.ts`, `Projek/src/app/api/requests/[id]/review/route.ts`, `Projek/src/app/api/requests/[id]/execute/route.ts`, `Projek/src/app/api/requests/[id]/cancel/route.ts`
- Create: `Projek/src/app/api/maintenance/route.ts`, `Projek/src/app/api/maintenance/[id]/route.ts`
- Create: `Projek/src/app/(protected)/requests/page.tsx`, `Projek/src/app/(protected)/maintenance/page.tsx`
- Test: `Projek/tests/integration/workflow-lifecycle.test.ts`

**Interfaces:**
- Consumes: `validateWorkflowTransition`, `formatRequestNumber`, `requireAuth`, `prisma`
- Produces:
  - End-to-end atomic workflows for `damage_reports`, `asset_requests` (`MUTASI`, `PERBAIKAN`, `PENGHAPUSAN`), `asset_mutations`, and `maintenance_records` (`TERJADWAL` direct by Admin; `PERBAIKAN` only via executed request)

- [x] **Step 1: Write failing integration test `tests/integration/workflow-lifecycle.test.ts`**
  Verify:
  1. Damage report by `STAF_UNIT` creates `DILAPORKAN` without mutating `assets.condition`; Admin verification updates `assets.condition`, logs `DAMAGE_VERIFIED` (`before`/`after`), transitions to `DITINDAKLANJUTI`, and links a `PERBAIKAN` request.
  2. Request submitted by `ADMIN_ASET` starts in `MENUNGGU_PERSETUJUAN`; `ADMIN_ASET` cannot approve or execute it directly (`403`); `KEPALA_BAGIAN` approves (`REQUEST_APPROVED` audit log with notes); `ADMIN_ASET` executes (`REQUEST_EXECUTED` audit log) → atomically applies mutation/repair/soft-disposal (`DIHAPUSKAN`).
  3. Completing `PERBAIKAN` maintenance sets `assets.status = AKTIF`, updates `condition = conditionAfter`, closes linked `damage_reports` to `SELESAI`, logs `MAINTENANCE_COMPLETED`.
  4. `ADMIN_ASET` can directly create/update `TERJADWAL` preventive maintenance (`MAINTENANCE_SCHEDULED`), but creating `PERBAIKAN` directly via `/api/maintenance` is rejected (`400`/`403`).

- [x] **Step 2: Run test to verify failure**
  Run: `bun test tests/integration/workflow-lifecycle.test.ts` → Expected: FAIL.

- [x] **Step 3: Implement services, API routes, `/requests` (5 tabs), and `/maintenance` UI**
  Provide clear status badges (color + Lucide icon + text), required reason/notes dialogs, and unit/location selectors for mutation requests.

- [x] **Step 4: Run test to verify pass**
  Run: `bun test tests/integration/workflow-lifecycle.test.ts` → Expected: PASS.

- [x] **Step 5: Commit**
  Commit `feat(workflow): implement damage verification, strict 3-stage approval workflow, and maintenance`.

---

### Task 9: Dashboard, 4 Integrated Reports, PDF/Excel Export & Audit Logs (`/`, `/reports`, `/audit-logs`)

**Files:**
- Create: `Projek/src/application/reports/report-service.ts`
- Create: `Projek/src/infrastructure/export/pdf-exporter.ts`
- Create: `Projek/src/infrastructure/export/excel-exporter.ts`
- Create: `Projek/src/app/api/dashboard/route.ts`
- Create: `Projek/src/app/api/reports/route.ts`, `Projek/src/app/api/reports/export/route.ts`
- Create: `Projek/src/app/api/audit-logs/route.ts`
- Create: `Projek/src/app/(protected)/page.tsx`
- Create: `Projek/src/app/(protected)/reports/page.tsx`
- Create: `Projek/src/app/(protected)/audit-logs/page.tsx`
- Test: `Projek/tests/integration/reports-export.test.ts`

**Interfaces:**
- Consumes: `calculateStraightLineDepreciation`, `requireAuth`, `prisma`
- Produces:
  - 4 report builders (`getAssetsByUnitReport` with parent-unit rollup, `getConditionSummaryReport`, `getMutationMaintenanceReport`, `getDepreciationReport`)
  - `exportReportToPdf(report): Buffer` & `exportReportToExcel(report): Promise<Buffer>`
  - Read-only `/api/audit-logs` & `/audit-logs` UI with expandable `before`/`after` JSON diff

- [x] **Step 1: Write failing integration test `tests/integration/reports-export.test.ts`**
  Verify: (1) parent unit filter (`KP`) rolls up child divisions (`KP-UMUM`, `KP-TI`, `KP-OPS`); (2) depreciation report matches `calculateStraightLineDepreciation` totals and excludes `DIHAPUSKAN` from active book value KPI; (3) `AUDITOR`, `KEPALA_BAGIAN`, `ADMIN_ASET` receive valid PDF (`%PDF-`) and XLSX (`PK`) buffers; (4) `STAF_UNIT` gets `403` on `/api/reports/export` and `/api/audit-logs`.

- [x] **Step 2: Run test to verify failure**
  Run: `bun test tests/integration/reports-export.test.ts` → Expected: FAIL.

- [x] **Step 3: Implement report service, PDF/Excel exporters, APIs, Dashboard (`/`), `/reports`, and `/audit-logs` UI**
  PDF includes PT Bank Aceh Syariah header, active filters, print timestamp, right-aligned Rupiah columns, depreciation anniversary-month footnote, and signature block (`Disiapkan Oleh` / `Disetujui Kepala Bagian`). Excel uses real numeric Rupiah format (`"Rp "#,##0`) and summary total rows. Dashboard renders KPI cards + Recharts charts (with accessible legends & tooltips).

- [x] **Step 4: Run test to verify pass**
  Run: `bun test tests/integration/reports-export.test.ts` → Expected: PASS.

- [x] **Step 5: Commit**
  Commit `feat(reports): add dashboard, 4 integrated reports, PDF/Excel exports, and audit log viewer`.

---

### Task 10: E2E Verification, Production Deployment Documentation & Final Audit

**Files:**
- Create: `Projek/tests/e2e/smoke.spec.ts` (Playwright E2E covering all 4 roles & core flows)
- Create: `Projek/README.md` (setup, env vars, Nginx/Caddy HTTPS reverse proxy config, `manage-privileged-user.ts` CLI guide, seed/migration commands)

**Interfaces:**
- Consumes: Running Next.js application + PostgreSQL `asset_bank`
- Produces: Verified production build (`next build`), full unit/integration test green run, and browser E2E verification

- [x] **Step 1: Write Playwright E2E test `tests/e2e/smoke.spec.ts`**
  Verify end-to-end in headless Chromium:
  - Login as `ADMIN_ASET`, register asset, verify QR code & `ASSET_UPDATED` audit log after editing acquisition cost.
  - Visit `/scan/[qrToken]` logged out → verify ONLY 5 public fields appear and `holderName`/location/cost do NOT appear in DOM.
  - Login as `STAF_UNIT`, submit mutation request → verify cannot approve or export PDF → login as `KEPALA_BAGIAN`, approve with note → login as `ADMIN_ASET`, execute → verify asset unit updated & mutation history + audit logs recorded.
  - Login as `AUDITOR` → verify read-only access and successful PDF + Excel report download.

- [x] **Step 2: Run full verification suite (`bun test`, `bun run build`, Playwright E2E)**
  Run: `bun test` → Expected: all unit & integration tests PASS.
  Run: `bun run build` → Expected: clean production build with zero TS/ESLint errors.
  Run E2E against running app → Expected: all E2E assertions PASS.

- [x] **Step 3: Write production deployment guide in `Projek/README.md`**
  Include exact `.env` variable table (`DATABASE_URL` vs `MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`), SQL/script setup for least-privilege PostgreSQL app user (`setup-db-roles.ts` & `prisma/setup-app-role.sql`), reverse proxy HTTPS configuration (Nginx + Caddy examples with `X-Forwarded-For` / `X-Forwarded-Proto`), `TRUST_PROXY=true`, explicit note that the in-memory rate limiter applies to single-instance deployments (use Redis/reverse-proxy rate limit for multi-instance), explicit production warning to create privileged accounts via `scripts/manage-privileged-user.ts` with strong passwords (never dummy seed passwords), and database migration & seed commands.

- [x] **Step 4: Final Commit**
  Commit `docs(deploy): add E2E tests and production HTTPS deployment guide`.

---

## Fase 2 (Revisi v2) — Multi-Cabang/KCP, 10 Peran, Persetujuan 2-Tahap, Foto Aset Aman, & Penyeragaman Layout

> **Prinsip Pelaksanaan Fase 2:** Seluruh migrasi bersifat **aditif** (dilarang mengedit migrasi sebelumnya); setiap task dikerjakan dengan siklus **TDD (Red → Green → Refactor)** terhadap `asset_bank_test`, diikuti **satu commit terpisah per task**, dan verifikasi ulang hak role `asset_bank_app` serta trigger *append-only* `audit_logs`.

### Review Focus Fase 2
1. **Isolasi antarcabang & anti-IDOR:** Pengguna Cabang A tidak dapat mengakses, mengedit, atau mengekspor (PDF/Excel) aset, pengguna, pengajuan, laporan kerusakan, pemeliharaan, maupun `audit_logs` milik Cabang B/KCP Cabang B/Admin Pusat — termasuk lewat ID langsung (`403 Forbidden`).
2. **Kuota 1 akun aktif per unit, Pergantian Tanpa Kekosongan, & `MENUNGGU_AKTIVASI`:** Partial unique index PostgreSQL hanya berlaku pada `account_status = 'AKTIF' AND is_active = true`, sehingga akun baru `MENUNGGU_AKTIVASI` boleh berdampingan dengan pejabat lama yang masih `AKTIF`; akun `MENUNGGU_AKTIVASI` tidak boleh login; saat Admin Pusat/CLI mengaktifkan akun baru (`USER_ACTIVATED` di `audit_logs`, dengan guard `activatedById ≠ createdById`), pejabat lama otomatis dinonaktifkan + sesi dicabut dalam 1 transaksi atomik, dan pengajuan berjalan tetap dapat dilanjutkan oleh pejabat baru karena diarahkan ke peran + unit.
3. **Alur persetujuan KCP 2 tahap vs Cabang/Pusat 1 tahap:** `STAF_KCP` → `KEPALA_KCP` → `KASIE_UMUM` cabang induk (antrean menampilkan nama Kepala KCP & Staf KCP) → eksekusi `ADMIN_CABANG`; kerusakan/pemeliharaan Cabang & Pusat disetujui `KASIE_UMUM`/`KASIE_OPERASIONAL` (bukan kepala); Mutasi & Penghapusan tetap disetujui `KEPALA_CABANG`/`KEPALA_BAGIAN`; aturan `reviewer ≠ requester` dan CAS `409` tetap ditegakkan.
4. **Keamanan unggah & penyajian foto aset:** Validasi magic bytes (tolak SVG & ekstensi palsu), maks 2 MB, re-encode via `sharp` (hapus EXIF/GPS & resize), nama file acak di luar `public/`, rate limit 30 req/menit per IP pada route foto scan, placeholder bila kosong, dan nol kebocoran data sensitif tambahan di `/scan/[qrToken]`.
5. **Layout seragam & responsif:** Halaman `/assets` dan `/reports` menggunakan `PageContainer`/`PageHeader` seragam, filter ringkas/lipat, kartu ringkasan horizontal, paginasi + header sticky, laporan dalam tab, terverifikasi di `1366×768` dan layar HP `375×812`.

---

### Task 11: Migrasi DB Aditif (KCP, 6 Peran Baru, Aktivasi Akun, Scope `audit_logs`, Workflow 2-Tahap, Foto Aset, Partial Unique Indexes)

**Files:**
- Modify: `Projek/prisma/schema.prisma`
- Create: `Projek/prisma/migrations/<timestamp>_v2_branch_kcp_workflow_photo/migration.sql`
- Modify: `Projek/scripts/setup-db-roles.ts` (verifikasi ulang grants `asset_bank_app` pasca-migrasi)
- Modify: `Projek/src/infrastructure/config/env.ts` & `Projek/.env.example` (tambah opsional `UPLOAD_DIR`, default `./storage/asset-photos`)
- Test: `Projek/tests/integration/v2-db-constraints.test.ts`

**Interfaces:**
- Produces:
  - Enum aditif: `UnitType.KCP`; `UserRole` (`ADMIN_CABANG`, `KASIE_UMUM`, `KASIE_OPERASIONAL`, `KEPALA_CABANG`, `KEPALA_KCP`, `STAF_KCP`); `UserAccountStatus` (`AKTIF`, `MENUNGGU_AKTIVASI`, `NONAKTIF`); `RequestType.PEMELIHARAAN`; `RequestStatus` (`MENUNGGU_PERSETUJUAN_TAHAP_1`, `MENUNGGU_PERSETUJUAN_TAHAP_2`); `ApprovalFlow` (`SINGLE_STAGE`, `TWO_STAGE_KCP`).
  - Kolom aditif: `users.account_status`, `users.created_by_id`, `users.activated_by_id`, `users.activated_at`; `assets.photo_storage_key`, `photo_mime_type`, `photo_updated_at`; `asset_requests.approval_flow`, `stage1_reviewed_by_id`, `stage1_reviewed_at`, `stage1_review_notes`; `damage_reports.stage1_reviewed_by_id`, `stage1_reviewed_at`, `stage1_review_notes`; `audit_logs.scope_unit_id`, `scope_branch_id`.
  - 4 partial unique indexes di `users` (`WHERE role = '...' AND account_status = 'AKTIF' AND is_active = true` — memungkinkan `MENUNGGU_AKTIVASI` berdampingan dengan pejabat lama yang masih `AKTIF`), constraint `chk_users_activator_not_creator` (`activated_by_id IS NULL OR created_by_id IS NULL OR activated_by_id <> created_by_id`), dan 3 CHECK constraints tambahan di `asset_requests` (`stage1_reviewed_by_id <> requested_by_id`, `reviewed_by_id <> stage1_reviewed_by_id`, `executed_by_id <> stage1_reviewed_by_id`).

- [x] **Step 1: Tulis tes integrasi gagal `tests/integration/v2-db-constraints.test.ts` (target `asset_bank_test`)**
  Uji: (1) partial unique index menolak pembuatan 2 akun aktif (`account_status = 'AKTIF' AND is_active = true`) untuk `ADMIN_CABANG`, `KEPALA_CABANG`, `KEPALA_KCP`, atau `STAF_KCP` pada unit yang sama, namun **mengizinkan** akun baru `MENUNGGU_AKTIVASI` berdampingan dengan pejabat lama yang masih `AKTIF` (pergantian tanpa kekosongan); (2) constraint `chk_users_activator_not_creator` menolak `activated_by_id = created_by_id`; (3) constraint `stage1_reviewed_by_id <> requested_by_id`, `reviewed_by_id <> stage1_reviewed_by_id`, dan `executed_by_id <> stage1_reviewed_by_id` menolak pelanggaran di level DB; (4) trigger `audit_logs` (`UPDATE`/`DELETE`/`TRUNCATE`) dan hak terbatas `asset_bank_app` tetap aktif penuh setelah penambahan kolom `scope_unit_id` & `scope_branch_id`.

- [x] **Step 2: Jalankan tes untuk verifikasi gagal (Red)**
  Run: `bun test tests/integration/v2-db-constraints.test.ts` → Expected: FAIL.

- [x] **Step 3: Perbarui `prisma/schema.prisma`, buat migrasi aditif baru, jalankan pada `asset_bank_test` terlebih dulu**
  Jangan mengubah file migrasi yang sudah diterapkan sebelumnya. Pastikan `UPLOAD_DIR` terdokumentasi di `.env.example` dan divalidasi di `env.ts`.

- [x] **Step 4: Jalankan tes pada `asset_bank_test` (Green), lalu backup `asset_bank` (`pg_dump`), terapkan migrasi + `db:setup-roles` pada `asset_bank`, dan verifikasi role `asset_bank_app`**
  Run: `bun test tests/integration/v2-db-constraints.test.ts` dan `bun test tests/integration/db-guards.test.ts` → Expected: PASS. Buat backup `pg_dump` `asset_bank` sebelum menjalankan `db:migrate` dan `db:setup-roles` pada `asset_bank`.

- [x] **Step 5: Commit terpisah & Checkpoint Pause (Task 11)**
  Commit `feat(db): add additive v2 schema for KCP, branch roles, 2-stage workflow, audit scope, photo metadata, and partial unique indexes`. **BERHENTI dan laporkan ringkasan Task 11 kepada user sebelum lanjut ke Task 12.**

---

### Task 12: Pure Domain v2 & Branch/Audit Scope Resolver (TDD)

**Files:**
- Modify: `Projek/src/domain/rbac.ts`
- Modify: `Projek/src/domain/workflow.ts`
- Modify: `Projek/src/domain/asset-code.ts` (tambah prefix nomor pengajuan `REQ-PML-...` untuk `PEMELIHARAAN`)
- Create: `Projek/src/domain/unit-hierarchy.ts` (aturan validasi induk–anak: `DIVISI → KANTOR_PUSAT`, `KCP → KANTOR_CABANG`, penempatan peran per tipe unit)
- Create: `Projek/src/application/scope/branch-scope.ts` (`resolveUserScope`, `assertUnitInScope`, `resolveAuditScope`)
- Modify/Create Tests: `Projek/tests/unit/domain/rbac.test.ts`, `workflow.test.ts`, `unit-hierarchy.test.ts`, `asset-code.test.ts`

**Interfaces:**
- Produces:
  - `canPerform(role: DomainUserRole, permission: Permission)` untuk 10 peran.
  - `validateUserMutationV2(input)` yang menegakkan batas ketat `ADMIN_ASET` (termasuk membuat `ADMIN_CABANG` dan mengaktifkan `MENUNGGU_AKTIVASI`) dan `ADMIN_CABANG` (membuat `KEPALA_CABANG`/`KEPALA_KCP` berstatus `MENUNGGU_AKTIVASI`, menonaktifkan pejabat lama di cabangnya, mengelola `STAF_KCP`, menolak peran lain/self-change/lintas cabang).
  - `validateWorkflowTransitionV2(input)` yang menentukan alur `TWO_STAGE_KCP` vs `SINGLE_STAGE` dan memvalidasi peran penyetuju (Tahap 1 `KEPALA_KCP`, Tahap 2 `KASIE_UMUM`, Cabang/Pusat kerusakan & pemeliharaan `KASIE_UMUM`/`KASIE_OPERASIONAL` bukan kepala, Mutasi/Penghapusan `KEPALA_CABANG`/`KEPALA_BAGIAN`, eksekusi `ADMIN_CABANG`/`ADMIN_ASET`).
  - `resolveUserScope(prisma, user)` → `{ isGlobal, branchId, accessibleUnitIds }` & `resolveAuditScope(prisma, unitId)` → `{ scopeUnitId, scopeBranchId }`.

- [x] **Step 1: Tulis unit test gagal untuk semua aturan domain v2 (`tests/unit/domain/*.test.ts`)**
  Cakup seluruh matriks 10 peran, hierarki `KCP → KANTOR_CABANG`, batas `ADMIN_CABANG` + `MENUNGGU_AKTIVASI`, alur 2-tahap KCP, alur Kasie Cabang/Pusat (memastikan `KEPALA_CABANG`/`KEPALA_BAGIAN` ditolak untuk perbaikan/pemeliharaan), dan Mutasi/Penghapusan oleh Kepala.

- [x] **Step 2: Jalankan unit test untuk verifikasi gagal (Red)**
  Run: `bun test tests/unit/domain` → Expected: FAIL.

- [x] **Step 3: Implementasikan modul domain murni (zero Next.js/Prisma imports di `src/domain/`) & `src/application/scope/branch-scope.ts`**

- [x] **Step 4: Jalankan unit test untuk verifikasi lulus (Green)**
  Run: `bun test tests/unit` → Expected: PASS.

- [x] **Step 5: Commit terpisah**
  Commit `feat(domain): implement v2 10-role RBAC, KCP hierarchy, branch SoD, 2-stage workflow state machine, and scope resolver`.

---

### Task 13: Isolasi Antarcabang (Anti-IDOR), Manajemen Pengguna Cabang (`ADMIN_CABANG` + Aktivasi Pusat), & Audit Log Scoped

**Files:**
- Modify: `Projek/src/infrastructure/auth/session.ts` (tolak login/sesi bila `accountStatus !== "AKTIF"` atau `isActive !== true`; sertakan `unitType`, `branchId`)
- Modify: `Projek/src/app/api/auth/login/route.ts`, `logout/route.ts` (isi `scopeUnitId` & `scopeBranchId` pada `audit_logs`)
- Modify: `Projek/src/app/api/lookups/route.ts` (filter unit & lokasi berdasarkan `accessibleUnitIds`)
- Modify: `Projek/src/app/api/master/units/route.ts`, `[id]/route.ts` (dukung tipe `KCP` + validasi induk `KANTOR_CABANG`)
- Modify: `Projek/src/app/api/master/users/route.ts`, `[id]/route.ts` (dukung hak `ADMIN_CABANG` + aktivasi `MENUNGGU_AKTIVASI` oleh `ADMIN_ASET` + error `409` untuk partial unique index + pencatatan `audit_logs` dengan `scopeBranchId`)
- Modify: `Projek/src/app/api/assets/route.ts`, `[id]/route.ts`, `[id]/qr/route.ts`, `src/app/api/scan/lookup/route.ts` (isolasi cabang ketat anti-IDOR + izin `ADMIN_CABANG`)
- Modify: `Projek/src/app/api/dashboard/route.ts`, `reports/route.ts`, `reports/export/route.ts`, `src/application/reports/report-service.ts` (isolasi cabang ketat + tolak `403` untuk `?unitId=` lintas cabang pada tampilan & ekspor PDF/Excel)
- Modify: `Projek/src/app/api/audit-logs/route.ts` (isi `scopeUnitId`/`scopeBranchId` di semua penulis log; filter ketat `scopeBranchId = user.branchId` untuk `ADMIN_CABANG`/`KEPALA_CABANG`)
- Modify: `Projek/scripts/manage-privileged-user.ts` (dukung peran baru & aktivasi akun)
- Modify: `Projek/src/components/layout/app-shell.tsx`, `src/components/ui/primitives.tsx`, `src/components/master/master-client.tsx`, `src/app/(protected)/master/page.tsx`, `src/app/(protected)/audit-logs/page.tsx`
- Test: `Projek/tests/integration/branch-isolation-admin.test.ts`

- [x] **Step 1: Tulis tes integrasi gagal `tests/integration/branch-isolation-admin.test.ts` (target `asset_bank_test`)**
  Verifikasi:
  1. Isolasi penuh Cabang A (`KC-BNA` + `KCP-LMN`) vs Cabang B (`KC-LSM` + `KCP-KRU`): aset, detail/QR by ID, daftar & edit user by ID, dashboard, laporan, ekspor PDF/Excel (`?unitId=<KC-LSM>`), lookup, dan `audit_logs` → akses lintas cabang selalu `403` atau absen dari respons.
  2. `ADMIN_CABANG` tidak melihat log `ADMIN_ASET` (Pusat) maupun log Cabang B di `/api/audit-logs`, namun melihat aktivitas pegawai cabang + KCP miliknya sendiri.
  3. Pergantian pejabat tanpa kekosongan & aktivasi: `ADMIN_CABANG` membuat `KEPALA_CABANG`/`KEPALA_KCP` baru (`MENUNGGU_AKTIVASI`, berdampingan dengan pejabat lama yang masih `AKTIF`, akun baru ditolak login `401`/`403`); aktivator sama dengan pembuat ditolak `403`; saat `ADMIN_ASET` mengaktifkan akun baru (`USER_ACTIVATED` di `audit_logs` dengan `scopeBranchId`), pejabat lama otomatis dinonaktifkan + sesi dicabut dalam 1 transaksi atomik, dan pengajuan berjalan tetap dapat disetujui oleh pejabat baru karena diarahkan ke peran + unit.
  4. Batas `ADMIN_CABANG`: dapat membuat `STAF_KCP` (`AKTIF`, maks 1 per KCP); ditolak `403` saat mencoba membuat/mengubah `ADMIN_CABANG`, `ADMIN_ASET`, `AUDITOR`, `KASIE_*`, atau mengubah akunnya sendiri.
  5. Seluruh operasi akun tercatat di `audit_logs` dengan `scopeUnitId` dan `scopeBranchId` yang akurat.

- [x] **Step 2: Jalankan tes untuk verifikasi gagal (Red)**
  Run: `bun test tests/integration/branch-isolation-admin.test.ts` → Expected: FAIL.

- [x] **Step 3: Implementasikan isolasi cabang di seluruh API, manajemen user cabang, audit log scoped, dan pembaruan UI `/master` & `AppShell`**
  Pastikan semua penulis `audit_logs` mengisi `scopeUnitId` & `scopeBranchId`, dan `AppShell` menampilkan menu yang sesuai untuk 10 peran (termasuk tab Pengguna cabang untuk `ADMIN_CABANG` dengan badge status `MENUNGGU AKTIVASI`).

- [x] **Step 4: Jalankan tes integrasi (berurutan per file) untuk verifikasi lulus (Green)**
  Run: `bun test tests/integration/branch-isolation-admin.test.ts`, `master-users-sod.test.ts`, `assets-audit.test.ts`, `reports-export.test.ts` → Expected: PASS.

- [x] **Step 5: Commit terpisah & Checkpoint Pause (Task 13)**
  Commit `feat(scope): enforce strict branch/KCP isolation, ADMIN_CABANG user governance with pending activation, and branch-scoped audit logs`. **BERHENTI dan laporkan ringkasan Task 13 kepada user sebelum lanjut ke Task 14.**

---

### Task 14: Alur Persetujuan 2-Tahap KCP & Kasie Umum/Operasional (`/requests`, `/maintenance`)

**Files:**
- Modify: `Projek/src/app/api/damage-reports/route.ts`, `Projek/src/app/api/damage-reports/[id]/verify/route.ts`
- Modify: `Projek/src/app/api/requests/route.ts`, `[id]/review/route.ts`, `[id]/execute/route.ts`, `[id]/cancel/route.ts`
- Modify: `Projek/src/app/api/maintenance/route.ts`, `[id]/route.ts`
- Modify: `Projek/src/components/requests/requests-client.tsx`, `Projek/src/app/(protected)/requests/page.tsx`
- Modify: `Projek/src/components/maintenance/maintenance-client.tsx`, `Projek/src/app/(protected)/maintenance/page.tsx`
- Test: `Projek/tests/integration/v2-kcp-workflow.test.ts`

**Interfaces:**
- Produces:
  - API pengajuan (`POST /api/requests`, `POST /api/requests/[id]/review`, `POST /api/requests/[id]/execute`) mendukung `TWO_STAGE_KCP` (`MENUNGGU_PERSETUJUAN_TAHAP_1` → `MENUNGGU_PERSETUJUAN_TAHAP_2` → `DISETUJUI` → `DIEKSEKUSI`) serta `SINGLE_STAGE` dengan penentuan penyetuju berdasarkan lokasi aset & tipe pengajuan.
  - Response `GET /api/requests` menyertakan objek `requestedBy` (nama, NIP, peran, unit) dan `stage1ReviewedBy` (nama, NIP, peran, `stage1ReviewedAt`, `stage1ReviewNotes`) agar antrean `KASIE_UMUM` menampilkan secara eksplisit nama **Kepala KCP yang menyetujui** dan **Staf KCP yang mengajukan**.
  - `POST /api/damage-reports` & `[id]/verify` mendukung alur `STAF_KCP` → persetujuan/verifikasi Tahap 1 `KEPALA_KCP` → persetujuan akhir `KASIE_UMUM` cabang induk → eksekusi `ADMIN_CABANG`, serta alur Cabang & Pusat melalui `KASIE_UMUM`/`KASIE_OPERASIONAL`.

- [x] **Step 1: Tulis tes integrasi gagal `tests/integration/v2-kcp-workflow.test.ts` (target `asset_bank_test`)**
  Verifikasi:
  1. `STAF_KCP` mengajukan perbaikan/pemeliharaan & laporan kerusakan → masuk `MENUNGGU_PERSETUJUAN_TAHAP_1` → `KASIE_UMUM` belum boleh langsung menyetujui (`403`/`409`), `KEPALA_CABANG` & `ADMIN_CABANG` ditolak (`403`) → `KEPALA_KCP` setuju (`REQUEST_STAGE1_APPROVED`) → status `MENUNGGU_PERSETUJUAN_TAHAP_2` → muncul di antrean `KASIE_UMUM` cabang induk lengkap dengan nama `KEPALA_KCP` & `STAF_KCP` → `KASIE_UMUM` cabang lain ditolak (`403`), `KASIE_UMUM` cabang induk setuju (`REQUEST_APPROVED`) → status `DISETUJUI` → `ADMIN_CABANG` eksekusi (`REQUEST_EXECUTED`).
  2. Kerusakan & pemeliharaan di Cabang dan Kantor Pusat: disetujui oleh `KASIE_UMUM` **atau** `KASIE_OPERASIONAL` (uji keduanya dapat menyetujui secara bergantian); `KEPALA_CABANG` & `KEPALA_BAGIAN` ditolak (`403`) untuk jenis ini.
  3. Mutasi & Penghapusan di Cabang/KCP disetujui `KEPALA_CABANG` (bukan Kasie) dan dieksekusi `ADMIN_CABANG`; di Pusat disetujui `KEPALA_BAGIAN` dan dieksekusi `ADMIN_ASET`.
  4. Konkurensi CAS (2 persetujuan tahap 1/2 bersamaan → 1 menang `200`, 1 gagal `409`), `reviewer ≠ requester`, dan seluruh tahap tercatat di `audit_logs` dengan `scopeBranchId`.

- [x] **Step 2: Jalankan tes untuk verifikasi gagal (Red)**
  Run: `bun test tests/integration/v2-kcp-workflow.test.ts` → Expected: FAIL.

- [x] **Step 3: Implementasikan API workflow 2-tahap KCP & Kasie, perbarui `/requests` dan `/maintenance` UI**
  Pastikan antrean `KASIE_UMUM` menampilkan badge tahap persetujuan, nama & unit KCP, nama Staf KCP pengaju, dan nama Kepala KCP penyetuju Tahap 1 + catatan.

- [x] **Step 4: Jalankan tes integrasi (berurutan per file) untuk verifikasi lulus (Green)**
  Run: `bun test tests/integration/v2-kcp-workflow.test.ts` dan `workflow-lifecycle.test.ts` → Expected: PASS.

- [x] **Step 5: Commit terpisah & Checkpoint Pause (Task 14)**
  Commit `feat(workflow): implement 2-stage KCP approval (KEPALA_KCP -> KASIE_UMUM -> ADMIN_CABANG) and Kasie approval for branch/HQ maintenance`. **BERHENTI dan laporkan ringkasan Task 14 kepada user sebelum lanjut ke Task 15.**

---

### Task 15: Foto Aset Aman (Magic Bytes, Strip EXIF/GPS, Penyimpanan Privat, Rate Limit) & Tampilan Foto pada `/scan/[qrToken]`

**Files:**
- Modify: `Projek/package.json` (pasang `sharp` dengan versi stabil terkunci)
- Create: `Projek/src/infrastructure/media/image-processor.ts` (validasi ukuran ≤2MB, validasi magic bytes JPEG/PNG/WebP, tolak SVG/non-image, re-encode WebP + resize max 1200px + strip EXIF/GPS via `sharp`)
- Create: `Projek/src/infrastructure/media/photo-storage.ts` (simpan/baca file dengan nama acak 32-hex di `UPLOAD_DIR` luar `public/`, validasi path anti-traversal)
- Create: `Projek/src/app/api/assets/[id]/photo/route.ts` (`POST` unggah foto dengan CSRF + RBAC + scope cabang + audit `ASSET_PHOTO_UPDATED`; `GET` terautentikasi + scope cabang)
- Create: `Projek/src/app/api/scan/[qrToken]/photo/route.ts` (`GET` publik dengan rate limiter `public_scan` 30 req/menit per IP, anti-enumerasi 404 identik, header `nosniff`)
- Modify: `Projek/src/application/scan/scan-whitelist.ts`, `Projek/src/application/scan/scan-service.ts`, `Projek/src/app/api/scan/[qrToken]/route.ts`, `Projek/src/app/scan/[qrToken]/page.tsx`
- Modify: `Projek/src/components/assets/assets-client.tsx`, `Projek/src/components/assets/asset-edit-form.tsx`, `Projek/src/app/(protected)/assets/[id]/page.tsx`
- Test: `Projek/tests/unit/image-processor.test.ts`, `Projek/tests/integration/asset-photo-security.test.ts`

**Interfaces:**
- Produces:
  - `validateAndProcessAssetPhoto(buffer: Buffer): Promise<{ data: Buffer; mimeType: "image/webp"; width: number; height: number }>`
  - `saveAssetPhoto(processed: Buffer): Promise<string>` & `readAssetPhoto(storageKey: string): Promise<Buffer | null>`
  - Payload publik scan: `{ assetCode, name, categoryName, condition, status, hasPhoto, photoUrl }` (tanpa data sensitif lain).

- [x] **Step 1: Tulis unit test & tes integrasi gagal (`tests/unit/image-processor.test.ts`, `tests/integration/asset-photo-security.test.ts`)**
  Uji:
  1. Valid JPEG/PNG/WebP berhasil diproses menjadi WebP, ukuran diperkecil bila >1200px, dan metadata EXIF/GPS yang ditanam di input JPEG **hilang total** dari output WebP.
  2. File SVG (termasuk SVG yang dinamai `.jpg` dengan `Content-Type: image/jpeg`), file HTML/PDF, dan file > 2 MB ditolak `400 Bad Request`.
  3. Unggah foto oleh `STAF_UNIT`/`AUDITOR` atau `ADMIN_CABANG` lintas cabang ditolak `403`; tanpa CSRF Origin ditolak `403`; unggah sah oleh `ADMIN_ASET`/`ADMIN_CABANG` se-cabang menghasilkan file acak di luar `public/` dan menulis `ASSET_PHOTO_UPDATED` di `audit_logs`.
  4. `GET /api/scan/[qrToken]/photo` menyajikan `image/webp` dengan `X-Content-Type-Options: nosniff`, mengembalikan `404` identik bila token tidak ditemukan/belum ada foto, dan menegakkan rate limit 30 req/menit (`429`).
  5. Halaman `/scan/[qrToken]` publik menampilkan gambar bila ada foto dan placeholder bila belum ada foto, sambil tetap menyembunyikan pemegang/unit/lokasi/nilai finansial.

- [x] **Step 2: Jalankan tes untuk verifikasi gagal (Red)**
  Run: `bun test tests/unit/image-processor.test.ts tests/integration/asset-photo-security.test.ts` → Expected: FAIL.

- [x] **Step 3: Pasang `sharp`, implementasikan processor/storage/routes foto, dan integrasikan di form aset & `/scan/[qrToken]`**

- [x] **Step 4: Jalankan tes untuk verifikasi lulus (Green)**
  Run: `bun test tests/unit/image-processor.test.ts`, `tests/unit/scan-whitelist.test.ts`, `tests/integration/asset-photo-security.test.ts`, `tests/integration/scan-privacy.test.ts` → Expected: PASS.

- [x] **Step 5: Commit terpisah**
  Commit `feat(media): add secure server-reencoded asset photo upload (EXIF strip, magic bytes, private route) and display on public QR scan`.

---

### Task 16: Penyeragaman Layout (`/assets`, `/reports`), Tampilan Responsif Otomatis Lintas Perangkat, Seed Multi-Cabang/KCP + Foto Dummy Sintetis, & Suite E2E Lengkap

**Files:**
- Create: `Projek/src/components/layout/page-header.tsx` (`PageContainer`, `PageHeader`, `SummaryStatGrid`, `PaginationBar`)
- Modify: `Projek/src/app/layout.tsx`, `Projek/src/app/globals.css` (viewport meta `viewport-fit=cover`, safe-area inset utilities, input font `>= 16px` di layar kecil agar iOS tidak auto-zoom, target sentuh `>= 44×44px`)
- Modify: `Projek/src/components/layout/app-shell.tsx` (drawer layar kecil aksesibel keyboard: fokus/tutup dengan `Esc` & tap di luar; sidebar tetap di layar besar)
- Modify: `Projek/src/app/(protected)/page.tsx`, `assets/page.tsx`, `assets/[id]/page.tsx`, `requests/page.tsx`, `maintenance/page.tsx`, `reports/page.tsx`, `master/page.tsx`, `audit-logs/page.tsx` (seluruhnya menggunakan `PageContainer` & `PageHeader` seragam)
- Modify: `Projek/src/components/assets/assets-client.tsx` (grid ringkasan horizontal 4 kartu → 1 kol HP / 2 kol tablet / 4 kol desktop, filter ringkas 1 baris + panel lipat, tabel terpaginasi + header sticky, thumbnail foto)
- Modify: `Projek/src/components/reports/reports-client.tsx` (tab laporan horizontal + sub-tab mutasi/pemeliharaan, kartu ringkasan horizontal, filter ringkas 1 baris, tabel terpaginasi + header sticky)
- Modify: `Projek/src/components/requests/requests-client.tsx`, `maintenance-client.tsx`, `master-client.tsx`, `audit-logs-client.tsx`, `src/app/scan/page.tsx`, `src/app/scan/[qrToken]/page.tsx` (penyesuaian responsif 1 kol HP / 2 kol tablet / penuh desktop, kontainer scroll tabel internal tanpa overflow halaman, optimasi kamera `/scan` & `/scan/[qrToken]` di HP; **tanpa mengubah desain visual desktop, `@media print`, maupun ekspor PDF/Excel**)
- Modify: `Projek/src/app/api/assets/route.ts` (dukung parameter paginasi `page` & `pageSize` serta ringkasan KPI terhitung di server)
- Modify: `Projek/prisma/seed.ts` (1 Kantor Pusat + 3 Divisi, **2 Kantor Cabang** `KC-BNA` & `KC-LSM`, masing-masing **1 KCP** `KCP-LMN` & `KCP-KRU`, akun uji lengkap semua 10 peran, aset di semua unit termasuk foto contoh dummy WebP sintetis yang dibuat saat seed, idempoten)
- Modify: `Projek/README.md` (perbarui daftar akun demo 10 peran, arsitektur KCP, alur persetujuan 2-tahap, konfigurasi `UPLOAD_DIR` pada volume persisten + panduan backup `UPLOAD_DIR` selain `pg_dump` + catatan operasional foto perangkat saja tanpa layar login/ruangan/data sensitif, serta checklist deployment akhir: reverse proxy HTTPS, env produksi, akun privileged via CLI, backup + uji restore, uji kamera scanner QR di HP)
- Create/Modify Tests: `Projek/tests/e2e/v2-branch-kcp-layout.spec.ts`, `Projek/tests/e2e/responsive-matrix.spec.ts`, `Projek/tests/integration/security-route-matrix.test.ts`

- [ ] **Step 0: Ambil screenshot baseline desktop (`1366×768` & `1920×1080`) SEBELUM mengubah layout**
  Ambil screenshot baseline untuk `/login`, `/`, `/assets`, `/assets/[id]`, `/requests`, `/maintenance`, `/reports`, `/master`, `/audit-logs`, dan `/scan` pada viewport `1366×768` dan `1920×1080` agar dapat dibandingkan setelah implementasi.

- [ ] **Step 1: Perbarui `prisma/seed.ts` dengan struktur 1 KP + 2 Cabang + 2 KCP, akun uji 10 peran, dan foto contoh dummy WebP sintetis (idempoten)**
  Verifikasi `bun test tests/integration/db-guards.test.ts` tetap hijau (idempotensi seed & produksi guard).

- [ ] **Step 2: Bangun `PageContainer`, `PageHeader`, `SummaryStatGrid`, `PaginationBar`, seragamkan `/assets` & `/reports`, dan terapkan responsif otomatis (a–g) tanpa mengubah desain desktop**
  Pastikan: mobile-first breakpoint fluid (`sm`/`md`/`lg`/`xl`), safe-area HP, drawer keyboard+`Esc`+tap luar, tabel tidak menggeser halaman (`scrollWidth <= clientWidth`), susunan 1 kol HP / 2 kol tablet / penuh desktop, target sentuh ≥44×44px, font input ≥16px di HP (anti auto-zoom iOS), optimasi `/scan` & `/scan/[qrToken]` di HP, serta `@media print` & ekspor PDF/Excel tidak berubah.

- [ ] **Step 3: Perbarui matriks keamanan rute (`security-route-matrix.test.ts`) dan tulis Playwright E2E (`v2-branch-kcp-layout.spec.ts` & `responsive-matrix.spec.ts`)**
  E2E memverifikasi:
  1. Matriks 5 viewport (**`360×640`**, **`390×844`**, **`768×1024`**, **`1366×768`**, **`1920×1080`**) pada semua halaman utama (`/login`, `/`, `/assets`, `/assets/[id]`, `/requests`, `/maintenance`, `/reports`, `/master`, `/audit-logs`, `/scan`, `/scan/[qrToken]`): tidak ada horizontal scroll halaman (`scrollWidth <= clientWidth`), menu navigasi/drawer dapat dibuka & ditutup (`Esc` / tap luar), aksi utama tiap halaman dapat diklik.
  2. Perbandingan screenshot desktop (`1366×768` & `1920×1080`) pasca-perubahan terhadap baseline (memastikan tampilan desktop tidak berubah selain perbaikan layout panjang `/assets` & `/reports`).
  3. Isolasi antarcabang (`ADMIN_CABANG` `KC-BNA` tidak melihat aset/user/audit/ekspor milik `KC-LSM` maupun `KP`).
  4. Batas hak `ADMIN_CABANG` & alur pergantian `KEPALA_CABANG` (`MENUNGGU_AKTIVASI` → aktivasi oleh `ADMIN_ASET`).
  5. Alur persetujuan KCP 2 tahap (`STAF_KCP` → `KEPALA_KCP` → antrean `KASIE_UMUM` menampilkan nama Kepala KCP & Staf KCP → eksekusi `ADMIN_CABANG`).
  6. Unggah foto aset & tampilan foto (serta placeholder pada aset tanpa foto) di `/scan/[qrToken]` publik tanpa membocorkan data sensitif.

- [ ] **Step 4: Jalankan seluruh suite verifikasi akhir (`typecheck`, `build`, unit, seluruh integrasi berurutan, dan seluruh E2E Playwright pada `asset_bank_test`) + review akhir terhadap dokumen desain & checklist deployment di README**
  Run:
  - `bun run typecheck` & `bun run build`
  - `bun test tests/unit`
  - Seluruh file `tests/integration/*.test.ts` **berurutan per file**
  - `bun run test:e2e`
  Expected: 100% PASS, zero error.

- [ ] **Step 5: Commit terpisah & Laporan Checkpoint Task 16**
  Commit `feat(ui): unify assets/reports layout, add automatic responsive layout across 5 viewports, expand multi-branch/KCP seed with synthetic photos, and add v2 E2E suite`.
