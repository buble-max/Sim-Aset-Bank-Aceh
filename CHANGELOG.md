# Changelog — SIM Aset PT Bank Aceh Syariah

Seluruh perubahan penting pada aplikasi ini dicatat secara kronologis.

---

## [v2.0.0] — 2026-12-12 (Task 11–16)

### Ditambahkan
- **Hierarki Multi-Cabang & KCP (Task 11–13):**
  - Tipe unit `KCP` (*Kantor Cabang Pembantu*) di bawah `KANTOR_CABANG`, beserta 6 peran baru: `ADMIN_CABANG`, `KASIE_UMUM`, `KASIE_OPERASIONAL`, `KEPALA_CABANG`, `KEPALA_KCP`, dan `STAF_KCP` (total 10 peran).
  - Helper isolasi scope terpusat (`buildScopeFilter` / `getRequestScope` / `resolveScopedUnitFilter`) untuk seluruh endpoint & SSR; respons anti-enumerasi identik (`404` untuk ID langsung, `403` untuk filter/ekspor unit luar cakupan).
  - Kolom `scope_unit_id` & `scope_branch_id` pada `audit_logs` (*append-only* tetap aktif); log lama bernilai `NULL` hanya terlihat oleh peran pusat global.
  - Tata kelola `ADMIN_CABANG` dengan partial unique index khusus status `AKTIF`, siklus `MENUNGGU_AKTIVASI` untuk pejabat cabang/KCP baru, guard `activated_by_id <> created_by_id`, dan serah-terima atomik tanpa kekosongan (`USER_ACTIVATED`).
- **Alur Persetujuan 2 Tahap KCP & Kasie (Task 14):**
  - Alur 2 tahap KCP: `STAF_KCP` → `KEPALA_KCP` (Tahap 1) → `KASIE_UMUM` cabang induk (Tahap 2, menampilkan unit KCP, nama Staf pengaju, nama Kepala KCP & catatan Tahap 1) → eksekusi `ADMIN_CABANG`.
  - Kerusakan & pemeliharaan di Cabang dan Kantor Pusat disetujui salah satu dari `KASIE_UMUM` atau `KASIE_OPERASIONAL`; Mutasi & Penghapusan tetap oleh `KEPALA_CABANG` / `KEPALA_BAGIAN`.
  - Constraint DB tambahan (`stage1_reviewed_by_id <> requested_by_id`, `reviewed_by_id <> stage1_reviewed_by_id`, `executed_by_id <> stage1_reviewed_by_id`) dan CAS konkurensi (`409 Conflict`).
- **Foto Aset Aman & Scan QR Publik (Task 15):**
  - Unggah foto (`POST /api/assets/[id]/photo`) dengan pembatasan body `<= 2 MB` di level stream (`413`), validasi *magic bytes* JPEG/PNG/WebP (menolak SVG & ekstensi palsu), anti *decompression bomb* `25 MP`, strip EXIF/GPS & re-encode WebP via `sharp`, penyimpanan privat `UPLOAD_DIR` di luar `public/` dengan kunci acak 32-hex, hapus file lama otomatis, dan audit `ASSET_PHOTO_UPDATED`.
  - Penyajian foto publik via `GET /api/scan/[qrToken]/photo` (rate limit `30/menit/IP`, `nosniff`, `Cache-Control: private`, anti-enumerasi `404` identik) dan tampilan foto / placeholder pada `/scan/[qrToken]` bersama 5 field whitelist tanpa kebocoran data sensitif.
- **Penyeragaman Layout, Paginasi Server, Responsif 5 Viewport, & Deployment Docker (Task 16):**
  - Paginasi sisi server (`pageSize <= 100`) pada `/api/assets`, `/api/requests`, `/api/reports`, dan `/api/audit-logs`.
  - Komponen seragam (`PageContainer`, `PageHeader`, `SummaryStatGrid`, `PaginationBar`), perbaikan layout `/assets` & `/reports` (KPI horizontal, filter ringkas/lipat, tab laporan, header tabel sticky), serta tampilan responsif otomatis teruji pada 5 viewport (`360×640`, `390×844`, `768×1024`, `1366×768`, `1920×1080`) dengan drawer mobile aksesibel (`Esc`/tap luar), target sentuh `>= 44×44px`, dan input `>= 16px` di HP.
  - Seed dummy v2 (1 KP + 3 Divisi, 2 Cabang `KC-BNA`/`KC-LSM`, 2 KCP `KCP-LMN`/`KCP-KRU`, 18 akun 10 peran aktif, 26 aset + 8 foto sintetis WebP).
  - Cap ekspor (`1.000` baris PDF, `2.000` baris Excel) + rate limit ganda (`15/menit/user`, `30/menit/IP`), Next.js `output: "standalone"`, `Dockerfile`, `docker-compose.prod.yml`, `.env.production.example`, dan panduan deployment server kecil + Cloudflare Tunnel.

---

## [v1.0.0] — 2026-12-10 (Task 1–10)

### Ditambahkan
- Fondasi aplikasi Next.js App Router + Prisma + PostgreSQL dengan pemisahan role migrasi vs role aplikasi terbatas `asset_bank_app` dan trigger *append-only* pada `audit_logs`.
- Autentikasi `scrypt`, sesi server-backed di PostgreSQL (`UPDATE revoked_at`), proteksi CSRF (`Origin`/`Host` + `Content-Type`), rate limiter login & scan publik, serta CLI `manage-privileged-user.ts`.
- Modul Master Data (Unit, Lokasi, Kategori, Pengguna dengan SoD), Pencatatan Aset + kode otomatis `BAS-<CAT>-<YEAR>-<SEQ4>` + stiker QR 192-bit CSPRNG + edit beraudit `before/after`.
- Pemindai QR in-app (`/scan`) dan halaman verifikasi QR publik (`/scan/[qrToken]`) dengan whitelist ketat 5 field.
- Laporan kerusakan, alur persetujuan 3 tahap ketat (Segregation of Duties + CAS `409`), pemeliharaan terjadwal/perbaikan, perhitungan penyusutan garis lurus, dasbor KPI & grafik, 4 laporan + ekspor PDF & Excel (anti *formula injection*), serta suite tes unit, integrasi, dan E2E Playwright pada `asset_bank_test`.
