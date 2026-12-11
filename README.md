# Sistem Informasi Manajemen Aset (SIM Aset) — PT Bank Aceh Syariah

Aplikasi web terintegrasi untuk pencatatan, pemantauan kondisi & QR code, persetujuan berjenjang ketat (Segregation of Duties), pemeliharaan, perhitungan penyusutan metode garis lurus, dan pelaporan aset (PDF/Excel) pada **PT Bank Aceh Syariah**.

## Arsitektur & Teknologi

- **Framework:** Next.js `15.5.29` (App Router, TypeScript strict), React 19, Tailwind CSS v4
- **Database:** PostgreSQL 17+ dengan Prisma ORM `6.8.2`
- **Keamanan:**
  - Password hashing `scrypt` dengan parameter tersemat (`N=16384,r=8,p=1`), perbandingan `timingSafeEqual`, serta dummy hash pada login gagal untuk mencegah enumerasi akun
  - Sesi tersimpan di PostgreSQL (`sessions`) dengan pencabutan melalui `UPDATE revoked_at` (tanpa hak `DELETE`)
  - Perlindungan CSRF pada semua endpoint mutasi (validasi header `Origin`/`Host` + `Content-Type: application/json`, cookie `HttpOnly; SameSite=Lax; Secure` di produksi)
  - Pemisahan role database: role migrasi (pemilik skema) vs role aplikasi terbatas `asset_bank_app` (`SELECT/INSERT/UPDATE` pada tabel operasional; hanya `SELECT/INSERT` pada `audit_logs`, tanpa `DELETE`/`TRUNCATE`/DDL)
  - Log audit `audit_logs` bersifat *append-only* yang ditegakkan dengan trigger PostgreSQL `BEFORE UPDATE OR DELETE` dan `BEFORE TRUNCATE`
  - Pemindaian QR publik (`/scan/[qrToken]` & `/api/scan/[qrToken]`) hanya mengembalikan 5 field whitelist (`assetCode`, `name`, `categoryName`, `condition`, `status`), menggunakan token acak 192-bit CSPRNG, anti-enumerasi 404 identik, dan rate limit 30 req/menit per IP
  - Ekspor Excel (`.xlsx`) menerapkan proteksi *formula injection* (`=`, `+`, `-`, `@`, `\t`, `\r`) dan pencatatan `REPORT_EXPORTED` di `audit_logs`

---

## Prasyarat

- Node.js 20+ atau Bun 1.4+
- PostgreSQL 16/17+
- Reverse proxy HTTPS (Nginx, Caddy, atau Cloudflare Tunnel) untuk produksi — wajib agar kamera scanner QR in-app dan cookie `Secure` berfungsi

---

## Konfigurasi Environment (`.env`)

Salin `.env.example` menjadi `.env` dan isi nilai sesuai lingkungan Anda. **Jangan pernah men-commit file `.env` ke Git.**

Variabel utama:
- `MIGRATION_DATABASE_URL`: koneksi PostgreSQL menggunakan user **pemilik skema** (hanya dipakai saat migrasi/DDL dan setup role).
- `DATABASE_URL`: koneksi PostgreSQL menggunakan user terbatas **`asset_bank_app`** (dipakai oleh aplikasi saat runtime).
- `TEST_DATABASE_URL` & `TEST_MIGRATION_DATABASE_URL`: koneksi khusus database pengujian **`asset_bank_test`** (terpisah dari `asset_bank`).
- `SESSION_SECRET`: string acak minimal 32 karakter (contoh: `openssl rand -hex 32`).
- `APP_URL`: URL publik aplikasi dengan HTTPS (contoh: `https://aset.contoh-bank.id`).
- `TRUST_PROXY`:
  - Setel `false` (default) bila aplikasi diakses langsung tanpa reverse proxy.
  - Setel `true` **hanya** bila aplikasi berjalan di belakang reverse proxy tepercaya (Cloudflare / Nginx) yang menyetel header `X-Forwarded-For` atau `CF-Connecting-IP`, agar rate limit per IP membaca alamat klien asli dan tidak mengelompokkan semua pengguna ke IP proxy.

---

## Urutan Deployment Produksi

Ikuti urutan langkah berikut secara berurutan pada server produksi:

### 1. Siapkan Database & Pembatasan Jaringan PostgreSQL
- Buat database `asset_bank` di PostgreSQL.
- **Pembatasan Port DB:** Batasi port PostgreSQL (`5432`) hanya ke `127.0.0.1` atau jaringan LAN/VLAN internal aplikasi (jangan pernah mengekspos port `5432` ke internet publik). Atur `listen_addresses` pada `postgresql.conf`, aturan firewall (`ufw`/`nftables`), dan `pg_hba.conf` dengan autentikasi `scram-sha-256`.

### 2. Jalankan Migrasi Menggunakan Role Pemilik Skema (`MIGRATION_DATABASE_URL`)
```bash
bun install --frozen-lockfile
bun run db:generate
bun run db:migrate
```
*(Prisma memakai `directUrl = env("MIGRATION_DATABASE_URL")` untuk DDL, trigger append-only `audit_logs`, dan constraint SoD.)*

### 3. Terapkan Role Database Terbatas (`asset_bank_app`)
Buat user PostgreSQL `asset_bank_app` dengan password kuat, lalu jalankan skrip pemberian hak terbatas (`prisma/setup-app-role.sql`):
```bash
bun run db:setup-roles
```
Ringkasan hak `asset_bank_app`:
- Tabel operasional (`units`, `locations`, `asset_categories`, `users`, `sessions`, `assets`, `damage_reports`, `asset_requests`, `asset_mutations`, `maintenance_records`): `SELECT`, `INSERT`, `UPDATE` (tanpa `DELETE`, `TRUNCATE`, DDL).
- Tabel `audit_logs`: **hanya `SELECT` dan `INSERT`** (tanpa `UPDATE`, `DELETE`, `TRUNCATE`).

### 4. Buat Unit Awal & Akun Privileged Melalui CLI (Bukan Seed Dummy!)
> **Penting:** `prisma/seed.ts` **otomatis diblokir** ketika `NODE_ENV=production` (kecuali `ALLOW_DEMO_SEED=true` disetel secara eksplisit untuk lingkungan demo/staging). Jangan pernah menggunakan password dummy dari seed di server produksi.

Buat akun privileged (`ADMIN_ASET`, `KEPALA_BAGIAN`, `AUDITOR`) dengan password kuat (minimal 10 karakter, kombinasi huruf besar, huruf kecil, angka, dan simbol) melalui CLI resmi:
```bash
bun run user:privileged create \
  --nip=198501012010011001 \
  --name="Nama Kepala Bagian" \
  --email=kabag@bankaceh.co.id \
  --role=KEPALA_BAGIAN \
  --unit=KP-UMUM \
  --password="GantiPasswordKuat!2026"
```
Perintah lain yang didukung CLI: `set-role`, `deactivate`, `activate`. Setiap perubahan dicatat ke `audit_logs`.

### 5. Build & Jalankan Aplikasi dengan Role `asset_bank_app`
Pastikan `DATABASE_URL` pada environment runtime menunjuk ke user **`asset_bank_app`** dan `NODE_ENV=production`:
```bash
bun run build
NODE_ENV=production bun run start
```
Pada mode `NODE_ENV=production`:
- Kotak petunjuk akun dummy pada halaman `/login` otomatis disembunyikan.
- Cookie sesi menyalakan atribut `Secure` (wajib HTTPS).
- Header `Strict-Transport-Security` (`HSTS`) aktif otomatis.

---

## Konfigurasi Reverse Proxy HTTPS

### Contoh Nginx
```nginx
server {
    listen 443 ssl http2;
    server_name aset.contoh-bank.id;

    ssl_certificate     /etc/letsencrypt/live/aset.contoh-bank.id/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/aset.contoh-bank.id/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Setel `TRUST_PROXY=true` dan `APP_URL=https://aset.contoh-bank.id` di `.env` produksi.

### Contoh Caddy (HTTPS Otomatis)
```caddyfile
aset.contoh-bank.id {
    reverse_proxy 127.0.0.1:3000
}
```

---

## Strategi Backup & Pemulihan Database

Karena `audit_logs` bersifat *append-only* dan menyimpan jejak audit perbankan, jadwalkan backup harian terenkripsi di luar server aplikasi:

```bash
# Backup harian (cron 02:00 WIB) memakai role backup/pemilik skema
pg_dump --format=custom --no-owner --file=/var/backups/sim-aset/asset_bank_$(date +%F).dump "$MIGRATION_DATABASE_URL"
```
- Simpan retensi minimal 30 hari harian + 12 bulan bulanan di penyimpanan terpisah dengan enkripsi *at-rest*.
- Uji prosedur `pg_restore` secara berkala ke database staging terpisah (bukan `asset_bank`).

---

## Pengujian (Development & CI)

Semua tes integrasi dan E2E **wajib berjalan terhadap database terpisah `asset_bank_test`** (`USE_TEST_DB=true`). Guard otomatis akan menolak eksekusi apabila konfigurasi menunjuk ke `asset_bank`.

```bash
# Typecheck & Production Build
bun run typecheck
bun run build

# Unit Test
bun test tests/unit

# Tes Integrasi (jalankan berurutan per file terhadap asset_bank_test)
bun test tests/integration/db-guards.test.ts
bun test tests/integration/auth-session.test.ts
bun test tests/integration/master-users-sod.test.ts
bun test tests/integration/assets-audit.test.ts
bun test tests/integration/scan-privacy.test.ts
bun test tests/integration/workflow-lifecycle.test.ts
bun test tests/integration/reports-export.test.ts
bun test tests/integration/security-route-matrix.test.ts

# Tes E2E Playwright (otomatis mengunci ke asset_bank_test)
bun run test:e2e
```

---

## Keterbatasan yang Diketahui

1. **Rate Limiter In-Memory (Satu Instance):** Rate limiting pada login (`5/15 menit` per IP & akun), scan QR publik (`30/menit` per IP), dan ekspor laporan (`15/menit` per user) disimpan di memori proses Node/Bun. Konfigurasi ini berlaku untuk deployment **satu instance aplikasi**. Untuk skalabilitas multi-instance di masa depan, migrasi penyimpanan counter ke Redis/Upstash diperlukan.
2. **Pengujian Kamera Scanner QR Fisik:** Pemindai QR in-app (`html5-qrcode`) bergantung pada Web Camera API (`getUserMedia`) yang hanya aktif pada origin HTTPS atau `localhost`, dengan header `Permissions-Policy: camera=(self)`. Pengujian kamera pada perangkat HP sungguhan perlu dilakukan secara manual setelah deploy HTTPS; tersedia fallback input kode aset manual bila izin kamera ditolak.
3. **Tanpa Fitur Unggah Foto/Lampiran:** Sesuai batasan dokumen desain awal, laporan kerusakan dan data aset tidak menyertakan unggah foto/file biner.
4. **Cakupan Sistem:** Tidak terintegrasi dengan sistem *core banking* maupun sistem akuntansi (GL) sesuai batasan ruang lingkup.
