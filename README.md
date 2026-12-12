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
  - Pemindaian QR publik (`/scan/[qrToken]` & `/api/scan/[qrToken]`) hanya mengembalikan 5 field whitelist (`assetCode`, `name`, `categoryName`, `condition`, `status`) beserta foto aset privat (`/api/scan/[qrToken]/photo`), menggunakan token acak 192-bit CSPRNG, anti-enumerasi 404 identik, dan rate limit 30 req/menit per IP
  - Foto aset divalidasi batas ukuran `<= 2 MB` langsung di level stream request (sebelum buffer memori), validasi *magic bytes* (JPEG/PNG/WebP; menolak SVG dan ekstensi palsu), proteksi *decompression bomb* (`limitInputPixels: 25 MP`), diproses ulang via `sharp` menjadi WebP tanpa metadata EXIF/GPS, disimpan dengan nama acak di luar `public/` (`UPLOAD_DIR`), dan disajikan melalui route aplikasi dengan header `X-Content-Type-Options: nosniff`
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
- `UPLOAD_DIR`: direktori privat di luar `public/` untuk menyimpan foto aset WebP (default `./storage/asset-photos`; pada produksi wajib mengarah ke volume/penyimpanan persisten, mis. `/var/lib/sim-aset/asset-photos`).
- `TRUST_PROXY`:
  - Setel `false` (default) bila aplikasi diakses langsung tanpa reverse proxy.
  - Setel `true` **hanya** bila aplikasi berjalan di belakang reverse proxy tepercaya (Cloudflare / Nginx) yang menyetel header `X-Forwarded-For` atau `CF-Connecting-IP`, agar rate limit per IP membaca alamat klien asli dan tidak mengelompokkan semua pengguna ke IP proxy.

---

## Instalasi, Build, & Akses melalui Localhost

Panduan lengkap untuk menjalankan aplikasi secara lokal di komputer Anda hingga bisa diakses melalui `http://localhost:3000`.

### 1. Instalasi Dependensi
Masuk ke folder proyek lalu pasang seluruh dependensi:
```bash
cd Projek
bun install --frozen-lockfile
```

### 2. Siapkan File `.env`
Salin template `.env.example` menjadi `.env`:
```bash
# Linux / macOS
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```
Isi variabel pada `.env` untuk akses lokal:
- `NODE_ENV="development"`
- `APP_URL="http://localhost:3000"`
- `TRUST_PROXY="false"`
- `SESSION_SECRET`: isi string acak minimal 32 karakter (mis. dari `openssl rand -hex 32`)
- `MIGRATION_DATABASE_URL`: koneksi PostgreSQL user pemilik skema ke database `asset_bank`
- `DATABASE_URL`: koneksi PostgreSQL user terbatas `asset_bank_app` ke database `asset_bank`
- `APP_DB_ROLE_NAME="asset_bank_app"` dan `APP_DB_ROLE_PASSWORD`: password kuat (min. 12 karakter) untuk user `asset_bank_app`

### 3. Setup Database & Isi Data Dummy (Seed)
Pastikan database PostgreSQL `asset_bank` sudah dibuat, lalu jalankan perintah berikut secara berurutan:
```bash
# 1. Generate Prisma Client
bun run db:generate

# 2. Jalankan migrasi skema, trigger append-only audit_logs, dan constraint SoD
bun run db:migrate

# 3. Buat / perbarui role terbatas asset_bank_app dengan hak minimal
bun run db:setup-roles

# 4. Masukkan data dummy (5 unit, 6 lokasi, 4 kategori, 4 user, 12 aset ber-QR, dsb.)
bun run db:seed
```
> **Catatan:** Skrip `prisma/seed.ts` bersifat idempoten (aman dijalankan ulang tanpa menduplikasi data maupun `audit_logs`). Jika dijalankan pada server demo privat dengan `NODE_ENV=production`, gunakan:
> ```bash
> ALLOW_DEMO_SEED=true bun run db:seed
> ```

### 4. Jalankan & Akses via Localhost
**Opsi A — Mode Development (disarankan untuk demo/preview lokal di `http://localhost:3000`):**
```bash
bun run dev
```
Buka browser lalu kunjungi:
- Halaman utama / login: `http://localhost:3000` (otomatis diarahkan ke `http://localhost:3000/login`)
- Halaman pemindai QR: `http://localhost:3000/scan`

**Opsi B — Build & Jalankan Hasil Build Produksi:**
```bash
# Kompilasi production build
bun run build

# Jalankan server hasil build (port default 3000)
bun run start
```
> **Catatan HTTPS untuk `NODE_ENV=production`:** Saat `NODE_ENV=production`, cookie sesi menyalakan atribut `Secure` dan `APP_URL` wajib berawalan `https://`. Karena itu, mode `NODE_ENV=production` dijalankan di belakang reverse proxy HTTPS (Nginx/Caddy/Cloudflare Tunnel), sedangkan untuk preview lokal melalui `http://localhost:3000` gunakan `NODE_ENV=development` (`bun run dev`).

---

## Akun Demo / Dummy (Data Seed v2 — 10 Peran)

Seluruh akun berikut otomatis dibuat oleh `bun run db:seed` (`prisma/seed.ts`) untuk keperluan **demo privat / pengujian lokal**. Login dapat menggunakan **Email** maupun **NIP**.

**Password untuk semua akun dummy:** `DemoBank2026!`

| Unit / Cakupan | Peran | Email | NIP | Ringkasan Hak |
|---|---|---|---|---|
| **Kantor Pusat (`KP-UMUM`)** | `ADMIN_ASET` | `admin@demo.bankaceh.local` | `DEMO-ADM-001` | Global: Data Master, Aset/QR/Foto, Aktivasi Pejabat Cabang, Eksekusi Pengajuan, Pemeliharaan Terjadwal, Laporan & Ekspor, Log Audit |
| **Kantor Pusat (`KP-UMUM`)** | `KEPALA_BAGIAN` | `kabag@demo.bankaceh.local` | `DEMO-KBG-001` | Global: Setujui/Tolak Mutasi & Penghapusan Pusat, Laporan & Ekspor, Log Audit |
| **Kantor Pusat (`KP-OPS`)** | `AUDITOR` | `auditor@demo.bankaceh.local` | `DEMO-AUD-001` | Global Read-only: Dasbor, Aset, Pemeliharaan, Laporan & Ekspor, Log Audit |
| **Kantor Pusat (`KP-UMUM`)** | `KASIE_UMUM` | `kasie.umum.kp@demo.bankaceh.local` | `DEMO-KSU-KP` | Pusat: Setujui/Tolak Perbaikan & Pemeliharaan Pusat, Laporan & Ekspor |
| **Kantor Pusat (`KP-UMUM`)** | `KASIE_OPERASIONAL` | `kasie.ops.kp@demo.bankaceh.local` | `DEMO-KSO-KP` | Pusat: Setujui/Tolak Perbaikan & Pemeliharaan Pusat, Laporan & Ekspor |
| **Cabang Banda Aceh (`KC-BNA`)** | `ADMIN_CABANG` | `admin.bna@demo.bankaceh.local` | `DEMO-ACB-001` | Cabang `KC-BNA` + `KCP-LMN`: Aset/QR/Foto, Kelola Akun Cabang/KCP (pejabat baru `MENUNGGU_AKTIVASI`), Eksekusi, Log Audit Cabang |
| **Cabang Banda Aceh (`KC-BNA`)** | `KEPALA_CABANG` | `kacab.bna@demo.bankaceh.local` | `DEMO-KCB-001` | Cabang `KC-BNA` + `KCP-LMN`: Setujui/Tolak Mutasi & Penghapusan Cabang, Laporan & Ekspor, Log Audit Cabang |
| **Cabang Banda Aceh (`KC-BNA`)** | `KASIE_UMUM` | `kasie.umum.bna@demo.bankaceh.local` | `DEMO-KSU-BNA` | Cabang `KC-BNA` + `KCP-LMN`: Setujui Tahap 2 KCP & Perbaikan/Pemeliharaan Cabang |
| **Cabang Banda Aceh (`KC-BNA`)** | `KASIE_OPERASIONAL` | `kasie.ops.bna@demo.bankaceh.local` | `DEMO-KSO-BNA` | Cabang `KC-BNA` + `KCP-LMN`: Setujui Perbaikan/Pemeliharaan Cabang |
| **Cabang Banda Aceh (`KC-BNA`)** | `STAF_UNIT` | `staf@demo.bankaceh.local` | `DEMO-STF-001` | Cabang `KC-BNA` + `KCP-LMN`: Lihat Aset, Lapor Kerusakan, Ajukan Permintaan |
| **KCP Lamnyong (`KCP-LMN`)** | `KEPALA_KCP` | `kakcp.lmn@demo.bankaceh.local` | `DEMO-KKP-LMN` | Khusus `KCP-LMN`: Setujui/Verifikasi Tahap 1 Pengajuan/Kerusakan KCP |
| **KCP Lamnyong (`KCP-LMN`)** | `STAF_KCP` | `staf.lmn@demo.bankaceh.local` | `DEMO-SKP-LMN` | Khusus `KCP-LMN`: Lapor Kerusakan & Ajukan Pemeliharaan/Perbaikan KCP |
| **Cabang Lhokseumawe (`KC-LSM`)** | `ADMIN_CABANG`, `KEPALA_CABANG`, `KASIE_UMUM`, `KASIE_OPERASIONAL` | `admin.lsm@…`, `kacab.lsm@…`, `kasie.umum.lsm@…`, `kasie.ops.lsm@…` | `DEMO-*-002` / `*-LSM` | Terisolasi penuh di `KC-LSM` + `KCP-KRU` (tidak bisa mengakses data `KC-BNA` maupun `KP`) |
| **KCP Krueng Geukueh (`KCP-KRU`)** | `KEPALA_KCP`, `STAF_KCP` | `kakcp.kru@…`, `staf.kru@…` | `DEMO-KKP-KRU`, `DEMO-SKP-KRU` | Terisolasi penuh di `KCP-KRU` |

Ringkasan isi data dummy dari `bun run db:seed`:
- **8 Unit Kerja:** `KP` + `KP-UMUM`, `KP-TI`, `KP-OPS`, **2 Cabang** (`KC-BNA`, `KC-LSM`), dan **2 KCP** (`KCP-LMN`, `KCP-KRU`).
- **11 Lokasi Ruangan**, **4 Kategori Aset**, **18 Akun Uji (10 peran aktif)**, **26 Aset Contoh** (termasuk 8 foto sintetis WebP tanpa EXIF), pengajuan 2-tahap KCP di antrean `KASIE_UMUM`, jadwal pemeliharaan, laporan kerusakan, dan 3 penanda `audit_logs` berscope idempoten.

> **Peringatan Keamanan:** Akun dan password dummy di atas **dilarang keras** ada di lingkungan produksi. Di produksi, gunakan database baru, biarkan `ALLOW_DEMO_SEED=false`, dan buat seluruh akun resmi melalui CLI `bun run user:privileged`.

---

## Batas Keamanan, Rate Limit, & Kapasitas Ekspor

| Mekanisme | Nilai Batas | Keterangan |
|---|---|---|
| Login gagal | `5` percobaan / `15 menit` (per IP & akun) | Mengembalikan `429` + `Retry-After` |
| Scan QR & foto publik (`/scan/[qrToken]`, `/api/scan/[qrToken]`, `/api/scan/[qrToken]/photo`) | `30` req / `menit` per IP | Anti-enumerasi `404` identik + latency floor |
| Unggah foto aset (`POST /api/assets/[id]/photo`) | `20` req / `menit` per user, maks `2 MB`, maks `25 MP` | Re-encode WebP, strip EXIF/GPS |
| Paginasi API (`/api/assets`, `/api/requests`, `/api/reports`, `/api/audit-logs`) | Maks `100` baris per halaman (`pageSize <= 100`) | Ditolak `400` bila `> 100` |
| Ekspor Laporan PDF (`GET /api/reports/export?format=pdf`) | Maks **`1.000` baris** per ekspor, `15` ekspor/menit/user & `30`/menit/IP | Melindungi CPU & RAM server kecil |
| Ekspor Laporan Excel (`GET /api/reports/export?format=xlsx`) | Maks **`2.000` baris** per ekspor, `15` ekspor/menit/user & `30`/menit/IP | Formula injection escape aktif |

---

## Checklist Deployment Produksi Berurutan (Server Kecil Debian — Celeron, RAM ~1,8 GiB & Docker)

Konfigurasi siap pakai tersedia pada [Dockerfile](Dockerfile), [docker-compose.prod.yml](docker-compose.prod.yml), dan [.env.production.example](.env.production.example). **Jangan pernah melakukan `next build` atau `docker build` di dalam server Celeron RAM ~1,8 GiB.**

### Langkah 1 — Build Image Standalone di Laptop atau CI (Di Luar Server)
Aplikasi sudah memakai `output: "standalone"` pada `next.config.ts` dan `Dockerfile` multi-stage Debian (`oven/bun:1-debian` → `node:22-bookworm-slim`) yang otomatis memverifikasi native binary `sharp` Linux saat build.
```bash
# Jalankan di laptop pengembangan atau CI runner (bukan di server target):
docker build --platform linux/amd64 -t sim-aset-bank-aceh:v2.0.0 .

# Opsi A: Push ke private container registry (GHCR / Docker Hub Private)
docker push <registry>/sim-aset-bank-aceh:v2.0.0

# Opsi B: Transfer arsip image langsung ke server via SSH/SCP (tanpa build di server)
docker save sim-aset-bank-aceh:v2.0.0 | gzip > sim-aset-v2.0.0.tar.gz
scp sim-aset-v2.0.0.tar.gz user@server:/tmp/
# Di server:
gunzip -c /tmp/sim-aset-v2.0.0.tar.gz | docker load
```

### Langkah 2 — Siapkan Database Produksi BARU & Role Terbatas `asset_bank_app`
> **Penting:** Buat database produksi **BARU** (mis. `asset_bank_prod`), **jangan** memakai database demo `asset_bank` yang berisi data/akun dummy!
1. Buat database kosong `asset_bank_prod` serta user pemilik skema (`MIGRATION_DATABASE_URL`) dan role aplikasi terbatas `asset_bank_app` (`DATABASE_URL`).
2. Batasi port PostgreSQL (`5432`) hanya ke `127.0.0.1` atau LAN/VLAN internal (`listen_addresses`, firewall `ufw`, `pg_hba.conf` dengan `scram-sha-256`).
3. Jika PostgreSQL berada di host terpisah, aktifkan TLS (`ssl = on`, `hostssl`) dan sertakan `?sslmode=require` (atau `verify-full&sslrootcert=...`) pada `DATABASE_URL` dan `MIGRATION_DATABASE_URL`.
4. Jalankan migrasi & penguncian hak role terbatas dari mesin admin/CI yang terhubung ke DB produksi:
   ```bash
   bun run db:generate
   bun run db:migrate
   bun run db:setup-roles
   ```
5. Pastikan **seed demo TIDAK dijalankan** (`ALLOW_DEMO_SEED="false"`). Verifikasi tidak ada satu pun akun `@demo.bankaceh.local` di tabel `users`.

### Langkah 3 — Siapkan Unit Awal & Buat Akun Resmi Lewat CLI (`user:privileged`)
Buat unit kerja awal produksi (Kantor Pusat, Divisi, Cabang, KCP) lalu buat seluruh akun privileged resmi (`ADMIN_ASET`, `KEPALA_BAGIAN`, `AUDITOR`, `KASIE_UMUM`, `KASIE_OPERASIONAL`, `ADMIN_CABANG`, dll.) dengan password kuat (minimal 10 karakter, huruf besar/kecil, angka, simbol) lewat CLI:
```bash
bun run user:privileged --action create \
  --nip 198501012010011001 \
  --name "Nama Admin Aset Resmi" \
  --email admin.aset@contoh-bank.id \
  --role ADMIN_ASET \
  --unit-code KP-UMUM \
  --password "<PASSWORD_KUAT_PRODUKSI>"
```
Perintah yang didukung (`--action`): `create`, `set-role`, `deactivate`, `activate`.

### Langkah 4 — Siapkan `.env.production` & Direktori Persisten `UPLOAD_DIR` di Server
1. Salin `.env.production.example` menjadi `.env.production` (`chmod 600 .env.production`) dan isi:
   - `NODE_ENV="production"`
   - `TRUST_PROXY="true"`
   - `APP_URL="https://aset.contoh-bank.id"`
   - `SESSION_SECRET`: hasil baru dari `openssl rand -hex 32`
   - `DATABASE_URL`: memakai user terbatas **`asset_bank_app`** ke `asset_bank_prod` (+ `?sslmode=require` bila host terpisah)
   - `UPLOAD_DIR="/app/storage/asset-photos"`
   - `ALLOW_DEMO_SEED="false"`
2. Buat direktori penyimpanan foto persisten di host server dengan kepemilikan UID `1001` (user `nextjs` dalam container):
   ```bash
   sudo mkdir -p /var/lib/sim-aset/asset-photos
   sudo chown -R 1001:1001 /var/lib/sim-aset/asset-photos
   sudo chmod 750 /var/lib/sim-aset/asset-photos
   ```

### Langkah 5 — Jalankan Container dengan Batas Memori & Verifikasi `sharp`
Jalankan container menggunakan `docker-compose.prod.yml` (`mem_limit: 768m`, `NODE_OPTIONS="--max-old-space-size=512"`, port hanya di-bind ke `127.0.0.1:3000`):
```bash
SIM_ASET_IMAGE=sim-aset-bank-aceh:v2.0.0 docker compose -f docker-compose.prod.yml up -d
```
Verifikasi container sehat, `sharp` berfungsi di image Linux, dan port tidak terekspos ke `0.0.0.0`:
```bash
docker compose -f docker-compose.prod.yml ps
docker exec sim-aset-app node -e "const sharp = require('sharp'); console.log('sharp ok:', sharp.versions);"
ss -tlnp | grep 3000   # Pastikan hanya 127.0.0.1:3000 (atau tidak di-publish bila via jaringan Traefik)
```

### Langkah 6 — Reverse Proxy HTTPS (Dokploy/Traefik atau Cloudflare Tunnel)
Pastikan port aplikasi (`3000`) **tidak terbuka langsung ke internet** (firewall `ufw` hanya izinkan SSH/HTTPS sesuai kebijakan):
- **Opsi A — Dokploy / Traefik:** hubungkan service `sim-aset` ke `dokploy-network`, hapus mapping `ports: 127.0.0.1:3000:3000`, dan aktifkan label Traefik HTTPS Let's Encrypt (contoh ada di `docker-compose.prod.yml`).
- **Opsi B — Cloudflare Tunnel (`cloudflared`):** arahkan ingress hostname HTTPS ke `http://127.0.0.1:3000` tanpa membuka port masuk sama sekali di firewall server.
- **Opsi C — Nginx / Caddy:** contoh konfigurasi tersedia di bawah.

### Langkah 7 — Jadwalkan Backup Harian (`pg_dump` + `UPLOAD_DIR`) & Uji Restore
Pasang cron harian (mis. pukul `02:00 WIB`) untuk membuat backup berpasangan `pg_dump` (`asset_bank_prod`) + arsip `tar.gz` direktori `/var/lib/sim-aset/asset-photos` ke penyimpanan terpisah terenkripsi, lalu jadwalkan **uji restore bulanan** ke database sementara `asset_bank_restore_test` (langkah lengkap ada pada bagian Prosedur Backup & Restore di bawah).

### Langkah 8 — Uji Penerimaan Produksi (Smoke Check Pasca-Deploy)
1. Buka `https://<APP_URL>/login`: pastikan kotak akun dummy **tidak muncul**, sertifikat HTTPS valid, dan header `Strict-Transport-Security` + `X-Content-Type-Options: nosniff` aktif.
2. Uji login 4 peran utama (mis. `ADMIN_ASET`, `KEPALA_BAGIAN`/`KEPALA_CABANG`, `ADMIN_CABANG`/`KASIE_UMUM`, dan `AUDITOR`) serta verifikasi logout segera mencabut sesi.
3. Unggah 1 foto aset uji, lalu pindai label QR menggunakan **kamera HP fisik (Android & iOS) melalui HTTPS** ke `/scan` dan `/scan/[qrToken]` — pastikan kamera menyala, foto aset tampil bersih, dan hanya 5 field publik yang terlihat saat belum login.

---

## Urutan Deployment Produksi / Server

Ikuti urutan langkah berikut secara berurutan pada server produksi (HTTPS):

### 1. Siapkan Database, Enkripsi TLS (`sslmode`), & Pembatasan Jaringan PostgreSQL
- Buat database `asset_bank` di PostgreSQL.
- **Pembatasan Port DB:** Batasi port PostgreSQL (`5432`) hanya ke `127.0.0.1` atau jaringan LAN/VLAN internal aplikasi (jangan pernah mengekspos port `5432` ke internet publik). Atur `listen_addresses` pada `postgresql.conf`, aturan firewall (`ufw`/`nftables`), dan `pg_hba.conf` dengan autentikasi `scram-sha-256`.
- **Saran `sslmode` untuk Koneksi DB di Luar Host yang Sama:** Apabila server aplikasi dan server PostgreSQL berada di host terpisah (LAN/VLAN internal maupun antar-server), aktifkan TLS pada PostgreSQL (`ssl = on`, aturan `hostssl` di `pg_hba.conf`) dan tambahkan parameter `sslmode` pada `DATABASE_URL` dan `MIGRATION_DATABASE_URL`:
  - Minimum (enkripsi transport wajib): `?sslmode=require`
  - Direkomendasikan (mencegah MITM dengan verifikasi sertifikat CA & hostname): `?sslmode=verify-full&sslrootcert=/etc/ssl/certs/pg-ca.crt`
  - Contoh placeholder: `postgresql://APP_USER:APP_PASSWORD@DB_HOST:5432/asset_bank?sslmode=verify-full&sslrootcert=/etc/ssl/certs/pg-ca.crt`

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
bun run user:privileged --action create \
  --nip 198501012010011001 \
  --name "Nama Kepala Bagian" \
  --email kabag@contoh-bank.id \
  --role KEPALA_BAGIAN \
  --unit-code KP-UMUM \
  --password "<GANTI_PASSWORD_KUAT>"
```
Perintah lain yang didukung CLI (`--action`): `set-role`, `deactivate`, `activate`. Setiap perubahan dicatat ke `audit_logs`.

### 5. Build, Verifikasi `sharp` di Linux Produksi, & Penyimpanan Persisten `UPLOAD_DIR`
- **Instalasi & Verifikasi `sharp` pada Linux Server:**
  - `next.config.ts` sudah menyetel `serverExternalPackages: ["sharp"]` agar binary native `libvips` tidak di-bundle oleh Next.js.
  - Jalankan `bun install --frozen-lockfile` langsung pada mesin target Linux (atau image container Linux target) agar binary native `@img/sharp-linux-x64` / `@img/sharp-linux-arm64` yang sesuai terpasang. Jangan menyalin folder `node_modules` dari Windows/macOS ke server Linux.
  - Verifikasi sebelum menyalakan server produksi:
    ```bash
    bun -e "import sharp from 'sharp'; console.log('sharp', sharp.versions);"
    ```
    Pastikan output mencetak versi `vips` tanpa error `Could not load the "sharp" module` atau `glibc`/`musl` mismatch (di Alpine/musl, pastikan `@img/sharp-linuxmusl-*` terpasang; di Debian/Ubuntu glibc, `@img/sharp-linux-*`).
- **Penyimpanan Persisten `UPLOAD_DIR`:**
  - Arahkan `UPLOAD_DIR` ke direktori/volume persisten di luar folder build/container (mis. `/var/lib/sim-aset/asset-photos`) dengan kepemilikan user proses aplikasi (`chmod 750`, jangan pernah taruh di dalam `public/`).
  - Cek kebocoran file yatim & kapasitas disk secara berkala (aplikasi otomatis menghapus file lama ketika foto diganti).
- **Peringatan Privasi Operasional Foto Aset:**
  - Foto aset yang diunggah oleh `ADMIN_ASET` / `ADMIN_CABANG` **ditampilkan pada halaman verifikasi QR publik (`/scan/[qrToken]`)**.
  - Pastikan foto **hanya memperlihatkan perangkat/objek aset** — jangan memotret layar login, dashboard/monitor aktif, ruangan sensitif/brankas terbuka, dokumen nasabah, atau data rahasia bank.

### 6. Jalankan Aplikasi dengan Role `asset_bank_app`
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

## Prosedur Backup, Restore, & Uji Restore PostgreSQL

Karena `audit_logs` bersifat *append-only* dan menyimpan jejak audit perbankan, jadwalkan backup harian terenkripsi di luar server aplikasi dan lakukan uji restore berkala.

### 1. Prosedur Backup (`pg_dump` + Direktori Foto `UPLOAD_DIR`)
Jalankan backup harian (mis. cron `02:00 WIB`) untuk database PostgreSQL **dan** direktori foto aset `UPLOAD_DIR` secara berpasangan:
```bash
# A. Backup PostgreSQL format custom (terkompresi, mendukung restore selektif & konsisten)
pg_dump \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="/var/backups/sim-aset/asset_bank_$(date +%F).dump" \
  "$MIGRATION_DATABASE_URL"

# Verifikasi integritas arsip dump sebelum disimpan/diunggah
pg_restore --list "/var/backups/sim-aset/asset_bank_$(date +%F).dump" > /dev/null

# B. Backup direktori foto aset (UPLOAD_DIR) secara bersamaan
tar -czf "/var/backups/sim-aset/asset_photos_$(date +%F).tar.gz" -C "$UPLOAD_DIR" .

# Verifikasi isi arsip foto
tar -tzf "/var/backups/sim-aset/asset_photos_$(date +%F).tar.gz" > /dev/null
```
- Simpan retensi minimal 30 hari harian + 12 bulan bulanan di penyimpanan terpisah dengan enkripsi *at-rest*.

### 2. Prosedur Restore (`pg_restore` + Direktori Foto `UPLOAD_DIR`)
Untuk memulihkan ke database baru (mis. saat disaster recovery):
```bash
# 1. Buat database kosong dengan pemilik skema
createdb -h "$DB_HOST" -U "$MIGRATION_USER" asset_bank_recovered

# 2. Pulihkan skema, data, trigger, dan constraint dari file dump
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --single-transaction \
  --dbname="postgresql://${MIGRATION_USER}:${MIGRATION_PASSWORD}@${DB_HOST}:5432/asset_bank_recovered?sslmode=require" \
  "/var/backups/sim-aset/asset_bank_YYYY-MM-DD.dump"

# 3. Terapkan ulang hak terbatas untuk role aplikasi asset_bank_app
MIGRATION_DATABASE_URL="postgresql://${MIGRATION_USER}:${MIGRATION_PASSWORD}@${DB_HOST}:5432/asset_bank_recovered?sslmode=require" \
  bun run db:setup-roles

# 4. Pulihkan file foto aset ke direktori UPLOAD_DIR persisten
mkdir -p "$UPLOAD_DIR"
tar -xzf "/var/backups/sim-aset/asset_photos_YYYY-MM-DD.tar.gz" -C "$UPLOAD_DIR"
```

### 3. Langkah Uji Restore Berkala (Minimal Sebulan Sekali)
Jangan pernah menguji restore ke database `asset_bank` produksi. Gunakan database sementara `asset_bank_restore_test`:
1. Buat database sementara `asset_bank_restore_test` lalu jalankan `pg_restore` dari arsip dump terbaru menggunakan langkah di atas.
2. Jalankan kueri verifikasi integritas data, trigger *append-only*, constraint SoD, dan hak `asset_bank_app`:
   ```sql
   -- 1) Pastikan jumlah baris aset & log audit sesuai catatan backup
   SELECT (SELECT count(*) FROM assets) AS total_assets,
          (SELECT count(*) FROM audit_logs) AS total_audit_logs;

   -- 2) Pastikan kedua trigger append-only pada audit_logs terpulihkan
   SELECT tgname FROM pg_trigger
   WHERE tgrelid = 'public.audit_logs'::regclass AND NOT tgisinternal;
   -- Wajib muncul: trg_audit_logs_no_update_delete dan trg_audit_logs_no_truncate

   -- 3) Pastikan ketiga CHECK constraint SoD terpulihkan
   SELECT conname FROM pg_constraint
   WHERE conname IN (
     'chk_asset_requests_reviewer_not_requester',
     'chk_asset_requests_executor_not_reviewer',
     'chk_maintenance_perbaikan_requires_request'
   );

   -- 4) Pastikan role asset_bank_app hanya punya SELECT/INSERT pada audit_logs
   SELECT table_name, privilege_type FROM information_schema.role_table_grants
   WHERE grantee = 'asset_bank_app' AND table_name = 'audit_logs';
   ```
3. Catat hasil uji restore (tanggal, file dump, waktu pemulihan/RTO, hasil kueri) di log operasional, lalu hapus database sementara:
   ```bash
   dropdb -h "$DB_HOST" -U "$MIGRATION_USER" asset_bank_restore_test
   ```

---

## Keputusan Desain yang Disengaja

1. **Pemohon Boleh Menjadi Eksekutor dengan Persetujuan Independen di Tengah:** `ADMIN_ASET` diperbolehkan mengajukan `MUTASI`, `PERBAIKAN`, atau `PENGHAPUSAN` untuk aset operasional. Pengajuan tersebut **wajib** disetujui secara independen oleh `KEPALA_BAGIAN` (`chk_asset_requests_reviewer_not_requester`: `reviewed_by_id <> requested_by_id`), baru kemudian dieksekusi oleh `ADMIN_ASET` (`chk_asset_requests_executor_not_reviewer`: `executed_by_id <> reviewed_by_id`). Dengan demikian, tidak ada satu pihak pun yang dapat menyetujui pengajuannya sendiri maupun mengeksekusi tanpa otorisasi `KEPALA_BAGIAN`.
2. **Manajemen Akun Privileged Hanya Lewat CLI (Anti-Eskalasi Privilese):** `ADMIN_ASET` melalui antarmuka web/API hanya boleh membuat, mengubah, mengaktifkan, atau menonaktifkan akun `STAF_UNIT`, dan dilarang mengubah akunnya sendiri. Pembuatan dan perubahan peran `KEPALA_BAGIAN`, `AUDITOR`, dan `ADMIN_ASET` sengaja dibatasi hanya melalui CLI pengelola sistem (`scripts/manage-privileged-user.ts`) untuk menutup celah pembuatan akun penyetuju palsu.
3. **Log Audit `audit_logs` Append-Only Absolut:** Tabel `audit_logs` diproteksi oleh trigger `BEFORE UPDATE OR DELETE`, trigger `BEFORE TRUNCATE`, serta hak minimal `asset_bank_app` (`SELECT, INSERT` saja). Karena catatan audit di `asset_bank` tidak dapat dihapus, seluruh pengujian otomatis diwajibkan memakai database terpisah `asset_bank_test`.
4. **Privasi Scan QR Publik (Strict 5-Field Whitelist):** Halaman `/scan/[qrToken]` dan `/api/scan/[qrToken]` bagi pengguna tanpa sesi sengaja hanya mengembalikan 5 field (`assetCode`, `name`, `categoryName`, `condition`, `status`). Nama pemegang aset, unit/lokasi ruangan, dan nilai perolehan/buku disembunyikan untuk menjaga kerahasiaan data internal perbankan.
5. **Alur Kerusakan 2 Langkah & Pemeliharaan Terkendali:** Laporan kerusakan dari `STAF_UNIT` (`damage_reports`) tidak otomatis mengubah kondisi aset sampai diverifikasi fisik oleh `ADMIN_ASET`. Pemeliharaan tipe `PERBAIKAN` wajib tertaut ke pengajuan yang telah disetujui `KEPALA_BAGIAN` (ditegakkan constraint DB `chk_maintenance_perbaikan_requires_request`); hanya pemeliharaan preventif `TERJADWAL` yang boleh dijadwalkan langsung oleh `ADMIN_ASET`.
6. **Hierarki Unit 1 Tingkat & Konvensi Penyusutan Garis Lurus:** Struktur unit mendukung 1 tingkat induk-anak (`KANTOR_PUSAT` → `DIVISI`, sedangkan `KANTOR_CABANG` berdiri sendiri) dengan *rollup* otomatis di laporan unit induk. Perhitungan penyusutan garis lurus dipusatkan di `src/domain/depreciation.ts` memakai konvensi bulan penuh berdasarkan tanggal ulang bulan (*anniversary day-of-month*) dan berhenti pada tanggal penghapusan (`disposedAt`).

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
bun test tests/integration/v2-db-constraints.test.ts
bun test tests/integration/auth-session.test.ts
bun test tests/integration/master-users-sod.test.ts
bun test tests/integration/branch-isolation-admin.test.ts
bun test tests/integration/assets-audit.test.ts
bun test tests/integration/asset-photo-security.test.ts
bun test tests/integration/scan-privacy.test.ts
bun test tests/integration/workflow-lifecycle.test.ts
bun test tests/integration/v2-kcp-workflow.test.ts
bun test tests/integration/reports-export.test.ts
bun test tests/integration/security-route-matrix.test.ts

# Tes E2E Playwright (otomatis mengunci ke asset_bank_test)
bun run test:e2e
```

---

## Keterbatasan yang Diketahui

1. **Rate Limiter In-Memory (Satu Instance):** Rate limiting pada login (`5/15 menit` per IP & akun), scan QR & foto publik (`30/menit` per IP), unggah foto (`20/menit` per user), dan ekspor laporan (`15/menit` per user & `30/menit` per IP) disimpan di memori proses Node/Bun. Konfigurasi ini berlaku untuk deployment **satu instance/container aplikasi**. Untuk skalabilitas multi-instance di masa depan, migrasi penyimpanan counter ke Redis/Upstash atau penerapan rate limit di reverse proxy diperlukan.
2. **Ketergantungan Tahap 2 KCP pada Jabatan `KASIE_UMUM` Cabang Induk:** Persetujuan Tahap 2 pengajuan KCP hanya dapat dilakukan oleh peran `KASIE_UMUM` cabang induk. Operasional produksi perlu memastikan prosedur akun `KASIE_UMUM` cadangan/pengganti bila pejabat utama berhalangan.
3. **Pengujian Kamera Scanner QR Fisik:** Pemindai QR in-app (`html5-qrcode`) bergantung pada Web Camera API (`getUserMedia`) yang hanya aktif pada origin HTTPS atau `localhost`, dengan header `Permissions-Policy: camera=(self)`. Pengujian kamera pada perangkat HP sungguhan perlu dilakukan secara manual setelah deploy HTTPS; tersedia fallback input kode aset manual bila izin kamera ditolak.
4. **Batasan Media Foto Aset:** Unggah foto hanya tersedia untuk profil foto aset (JPEG/PNG/WebP maks. 2 MB yang dikonversi ulang menjadi WebP tanpa EXIF/GPS di `UPLOAD_DIR`). Lampiran dokumen/file bebas pada laporan kerusakan atau pengajuan tidak disediakan untuk membatasi permukaan serangan unggah file.
5. **Cakupan Sistem:** Tidak terintegrasi dengan sistem *core banking* maupun sistem akuntansi (GL) sesuai batasan ruang lingkup.
