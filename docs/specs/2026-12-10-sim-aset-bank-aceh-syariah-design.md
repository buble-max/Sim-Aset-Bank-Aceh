# Dokumen Desain — Sistem Informasi Manajemen Aset Berbasis Web PT Bank Aceh Syariah

**Judul Proyek:** Rancang Bangun Sistem Informasi Manajemen Aset Berbasis Web pada PT Bank Aceh Syariah untuk Pencatatan, Pemantauan, dan Pelaporan Aset Secara Terintegrasi  
**Tanggal:** 2026-12-10  
**Status:** Final (Disetujui dengan Revisi Keamanan & Audit)  
**Ukuran Pekerjaan:** Proyek Penuh (Full-Stack Web Application — Siap Produksi)  
**Lokasi Proyek:** `D:\Project ibul\Project_magang\Projek`  
**Database Target:** PostgreSQL 17 — database `asset_bank` (`DATABASE_URL` diatur sepenuhnya melalui `.env`)

---

## 1. Tujuan & Latar Belakang (Intent & Why)

PT Bank Aceh Syariah membutuhkan sistem terintegrasi berbasis web untuk menggantikan pencatatan aset yang terpisah-pisah sehingga seluruh siklus hidup aset — mulai dari pencatatan awal dan pelabelan QR code, pemantauan kondisi/lokasi/mutasi/pemeliharaan, alur persetujuan berjenjang dengan pemisahan tugas ketat (*Segregation of Duties*), hingga pelaporan dan perhitungan penyusutan — dapat dikelola secara akurat, transparan, aman untuk akses publik HTTPS, dan memiliki jejak audit yang tidak dapat dimanipulasi (*tamper-evident / append-only*).

---

## 2. Ruang Lingkup: Goals, Non-Goals, dan Anti-Goals

### Goals (Harus Tercapai)
1. **Pencatatan Aset Terstandar:** Kode aset otomatis berdasarkan kategori & tahun perolehan, dilengkapi merek/spesifikasi, tanggal & nilai perolehan, lokasi, pemegang aset, serta label QR code siap cetak dengan token acak kriptografis 192-bit.
2. **Pemantauan Real-Time & Mobile QR (Kamera HP + Scanner In-App):** Pemantauan kondisi (`BAIK`, `RUSAK_RINGAN`, `RUSAK_BERAT`), lokasi & pemegang terkini, riwayat mutasi antarunit/cabang, jadwal & riwayat pemeliharaan, serta pemindaian QR code baik lewat **kamera bawaan HP** maupun **halaman Scan QR berkamera di dalam aplikasi** (dengan cadangan input kode aset manual bagi pengguna terautentikasi).
3. **Persetujuan Berjenjang Ketat (*Segregation of Duties*):** Seluruh pengajuan **mutasi**, **perbaikan dari kerusakan**, dan **penghapusan aset** (termasuk yang diajukan oleh `ADMIN_ASET` sendiri) **wajib disetujui `KEPALA_BAGIAN`** sebelum dieksekusi oleh `ADMIN_ASET`, dengan guard keras `reviewerId !== requestedById`. Pemisahan tugas juga ditegakkan pada manajemen akun pengguna.
4. **Pelaporan & Penyusutan Terintegrasi:** Dasbor ringkasan, laporan daftar aset per unit/cabang (termasuk *rollup* induk-divisi), rekap kondisi, laporan mutasi & pemeliharaan, perhitungan penyusutan **metode garis lurus**, dan ekspor **PDF** serta **Excel (.xlsx)**.
5. **Kontrol Akses (RBAC), Audit Append-Only, & Keamanan Siap Produksi:** 4 peran terisolasi di server & UI, `audit_logs` dilindungi trigger PostgreSQL agar tidak dapat di-`UPDATE`/`DELETE`, rate limiting pada login & scan publik, perlindungan CSRF (`Origin`/`Host` validation + `SameSite=Lax`), kebijakan password & sesi server-side aman, serta konfigurasi HTTPS di belakang reverse proxy.

### Non-Goals (Di Luar Ruang Lingkup — Keputusan Pengguna)
- **Tidak terintegrasi** dengan sistem *core banking* maupun sistem akuntansi/GL.
- **Tidak mencakup** seluruh cabang provinsi pada tahap awal — cakupan awal difokuskan pada **Kantor Pusat dan/atau 1 Kantor Cabang**.
- **Tidak mencakup** aplikasi mobile native (iOS/Android); pemindaian QR berjalan di browser mobile responsif (HTTPS).
- **Tidak menggunakan data asli Bank Aceh Syariah** — seluruh data awal murni **data contoh (dummy)**.

### Anti-Goals (Kegagalan Meskipun Teknis Berjalan)
- **Bypass persetujuan atau eskalasi hak akses oleh Admin:** `ADMIN_ASET` tidak boleh memutasi/menghapuskan/mengeksekusi perbaikan kerusakan tanpa persetujuan `KEPALA_BAGIAN`, dan tidak boleh membuat/mengaktifkan/mengubah akun menjadi `KEPALA_BAGIAN` atau `AUDITOR` maupun mengubah perannya sendiri.
- **Kebocoran data finansial/lokasi/pemegang lewat QR publik:** QR code yang dipindai tanpa login hanya menampilkan identitas minimal (Kode, Nama, Kategori, Kondisi, Status) — **menyembunyikan** Pemegang Aset, Lokasi/Unit, nilai perolehan, penyusutan, nilai buku, dan biaya pemeliharaan. Token QR tidak boleh berurutan/dapat ditebak.
- **Perubahan data aset atau pengguna tanpa jejak audit (atau log bisa diubah):** Setiap pengajuan, persetujuan/penolakan, eksekusi, edit aset (`ASSET_UPDATED` dengan diff `before`/`after`), dan perubahan akun pengguna wajib tercatat di `audit_logs` yang bersifat *append-only* hingga level trigger PostgreSQL.
- **Penghapusan fisik aset:** Penghapusan aset (*disposal*) harus berupa perubahan status menjadi `DIHAPUSKAN` (*soft-disposal*) tanpa endpoint `DELETE` fisik.
- **Tampilan generik ("AI slop") atau kontras rendah:** Antarmuka harus mencerminkan kredibilitas perbankan syariah yang rapi dan memenuhi standar aksesibilitas WCAG 2.2 AA.

---

## 3. Batasan Teknis & Lingkungan

- **Runtime pengembangan:** Node.js v24.15.0, Bun v1.4.5, Git.
- **Database:** PostgreSQL 17 — database **`asset_bank`**; string koneksi `DATABASE_URL` diatur sepenuhnya melalui file `.env` (tidak ditulis hard-coded di kode maupun dokumentasi).
- **Deployment produksi:** Aplikasi di-deploy ke server dan diakses publik melalui domain dengan **HTTPS di belakang reverse proxy** (mis. Nginx / Caddy / Cloudflare Tunnel).

---

## 4. Pendekatan Arsitektur (Approaches)

Tiga pendekatan telah dievaluasi bersama pengguna:
1. **Pendekatan A — Next.js App Router Full-Stack (DIPILIH):** Next.js (TypeScript) + Tailwind CSS + shadcn/ui + Prisma ORM + PostgreSQL `asset_bank`. Dipilih karena menyatukan frontend, API Routes, autentikasi RBAC, halaman QR mobile SSR + scanner in-app, dan generator PDF/Excel dalam satu proyek *type-safe* tanpa kerumitan CORS/multi-server, sambil tetap menjaga pemisahan layer Clean Architecture secara internal.
2. **Pendekatan B — Vite + React + Backend REST API Terpisah:** Ditunda karena menambah beban operasional 2 server, CORS, dan sinkronisasi kontrak ganda.
3. **Pendekatan C — Server-Rendered HTML/HTMX tanpa React:** Ditolak karena keterbatasan interaktivitas dasbor, filter tabel aset, grafik, dan komponen shadcn/ui.

### Struktur Layer Clean Architecture (`Projek/src/`) *(Keputusan Arsitektur)*
Mengikuti skill `software-architecture` (*Clean Architecture & Separation of Concerns*):
```text
Projek/
├── prisma/
│   ├── schema.prisma                # Skema database PostgreSQL asset_bank
│   ├── migrations/                  # Migrasi Prisma + migrasi SQL trigger append-only audit_logs
│   └── seed.ts                      # Data contoh (dummy): Kantor Pusat + Divisi, 1 Cabang, 4 kategori, 4 akun uji, sampel aset
├── scripts/
│   └── manage-privileged-user.ts    # CLI pengelola sistem untuk membuat/mengubah akun KEPALA_BAGIAN / AUDITOR / ADMIN_ASET
├── src/
│   ├── domain/                      # Pure TypeScript — tanpa import Next.js/Prisma
│   │   ├── depreciation.ts          # Rumus penyusutan metode garis lurus & jadwal
│   │   ├── asset-code.ts            # Generator format kode aset otomatis
│   │   ├── workflow.ts              # State machine persetujuan ketat + guard reviewer !== requester
│   │   ├── rbac.ts                  # Matriks izin 4 peran + guard SoD manajemen pengguna
│   │   ├── asset-diff.ts            # Penghitung diff before/after untuk audit ASSET_UPDATED
│   │   └── password-policy.ts       # Validasi kebijakan kompleksitas password
│   ├── application/                 # Use-case bisnis (bergantung pada interface repository)
│   │   ├── assets/
│   │   ├── requests/                # Mutasi, perbaikan, penghapusan (submit -> approve/reject -> execute)
│   │   ├── damage-reports/          # Lapor kerusakan -> verifikasi Admin -> tautkan ke pengajuan
│   │   ├── maintenance/             # Pemeliharaan terjadwal/preventif & eksekusi perbaikan
│   │   ├── users/                   # Manajemen user terbatas SoD + audit USER_*
│   │   └── reports/
│   ├── infrastructure/              # Implementasi konkret
│   │   ├── config/                  # Validasi env produksi (env.ts)
│   │   ├── db/                      # PrismaClient singleton + repository implementations
│   │   ├── auth/                    # Password hashing (scrypt) + server-backed session cookie
│   │   ├── security/                # Rate limiter (login & scan publik), CSRF Origin/Host guard, IP proxy resolver
│   │   ├── qr/                      # Token acak kriptografis 192-bit + generator QR (`qrcode`)
│   │   └── export/                  # Generator PDF & Excel (`exceljs`)
│   ├── components/                  # Komponen UI (shadcn/ui, QR scanner in-app, tabel, chart)
│   └── app/                         # Next.js App Router (Halaman SSR/Client + API Routes)
└── tests/                           # Unit tests (`bun test`) & E2E Playwright tests
```

---

## 5. Aktor & Matriks Hak Akses (RBAC + Segregation of Duties)

Empat peran pengguna dengan prinsip *least privilege* dan pemisahan tugas ketat:

| Modul / Aksi | `ADMIN_ASET` | `STAF_UNIT` | `KEPALA_BAGIAN` | `AUDITOR` |
| :--- | :---: | :---: | :---: | :---: |
| Dasbor Ringkasan | Semua unit | Unit sendiri | Semua unit | Semua unit |
| Master Unit, Lokasi, Kategori (`/master`) | **CRUD** | Tidak *(lookup dropdown saja)* | Tidak *(lookup saja)* | Tidak *(lookup saja)* |
| Manajemen Pengguna (`/master` tab Pengguna) | **Terbatas hanya akun `STAF_UNIT`** *(tidak boleh buat/aktifkan/ubah ke `KEPALA_BAGIAN`/`AUDITOR`, tidak boleh ubah peran sendiri)* | Tidak | Tidak | Tidak |
| Pembuatan/Ubah Peran `KEPALA_BAGIAN` & `AUDITOR` | **Dilarang di UI/API** — hanya via **CLI/seed oleh pengelola sistem** (`scripts/manage-privileged-user.ts`) | Tidak | Tidak | Tidak |
| Pencatatan Aset Baru & Edit Non-Mutasi *(wajib log `ASSET_UPDATED` before/after)* | **Ya** | Tidak | Tidak | Tidak |
| Lihat Daftar/Detail Aset & Cetak Label QR | Semua unit | Unit sendiri | Semua unit | Semua unit |
| Ubah Lokasi/Unit/Pemegang atau Status `DIHAPUSKAN` | **Hanya via eksekusi pengajuan `DISETUJUI`** | Tidak | Tidak | Tidak |
| Lapor Kerusakan Aset (`damage_reports`) | Ya | Ya (unit sendiri) | Tidak | Tidak |
| Verifikasi Laporan Kerusakan & Tindak Lanjut | **Ya** | Tidak | Tidak | Tidak |
| Ajukan Mutasi / Perbaikan / Penghapusan (`asset_requests`) | **Ya** *(tetap wajib disetujui Kepala Bagian)* | Ya (unit sendiri) | Tidak | Tidak |
| Setujui / Tolak Pengajuan *(wajib `reviewerId !== requestedById`)* | **Tidak** | Tidak | **Ya** | Tidak |
| Eksekusi Pengajuan Berstatus `DISETUJUI` | **Ya** | Tidak | Tidak | Tidak |
| Pemeliharaan Terjadwal/Preventif (`TERJADWAL`) | **CRUD Langsung** | Lihat (unit sendiri) | Lihat | Lihat |
| Laporan & Penyusutan (Lihat) | Semua unit | Unit sendiri | Semua unit | Semua unit |
| Ekspor Laporan ke PDF / Excel | **Ya** | **Tidak** | **Ya** | **Ya (Read-Only + Ekspor)** |
| Audit Log (`/audit-logs`, *append-only*) | Lihat | Tidak | Lihat | Lihat |

---

## 6. Desain Database PostgreSQL (`asset_bank`)

### Entitas Utama & Relasi
1. **`units`** — Hierarki 1 tingkat opsional (`KANTOR_PUSAT` / `KANTOR_CABANG` → `DIVISI`):
   - `id`, `code` (unik, mis. `KP`, `KP-UMUM`, `KP-TI`, `KC-BNA`), `name`, `type` (`KANTOR_PUSAT` | `KANTOR_CABANG` | `DIVISI`), `parentUnitId` (nullable FK → `units.id`), `address`, `isActive`, `createdAt`, `updatedAt`.
2. **`locations`** — Ruangan/area spesifik di dalam suatu unit.
   - `id`, `unitId` (FK → `units`), `code`, `name`, `floor`, `isActive`.
3. **`asset_categories`** — Master kategori aset + default masa manfaat penyusutan.
   - `id`, `code` (unik: `ELK`, `KND`, `FRN`, `GDG`), `name` (`Elektronik`, `Kendaraan`, `Furnitur`, `Gedung`), `defaultUsefulLifeYears` (default: 4, 8, 5, 20), `description`.
4. **`users`** — Akun pengguna dengan peran & penempatan unit.
   - `id`, `nip` (unik), `name`, `email` (unik), `passwordHash`, `role` (`ADMIN_ASET` | `STAF_UNIT` | `KEPALA_BAGIAN` | `AUDITOR`), `unitId` (FK → `units`), `isActive`, `lastLoginAt`, `createdAt`, `updatedAt`.
5. **`sessions`** — Sesi server-side yang dapat langsung dicabut (*revokable*):
   - `id`, `tokenHash` (unik, SHA-256), `userId` (FK → `users`), `ipAddress`, `userAgent`, `expiresAt`, `revokedAt` (nullable), `createdAt`.
6. **`assets`** — Tabel inti aset.
   - `id`, `assetCode` (unik: `BAS-<KODE_KAT>-<TAHUN>-<SEQ4>`), `qrToken` (unik, **token acak kriptografis 24-byte `base64url` / 32 karakter — tidak dapat ditebak**).
   - `name`, `categoryId` (FK), `brand`, `model`, `specifications` (text), `serialNumber` (opsional).
   - `acquisitionDate` (date), `acquisitionCost` (Decimal 15,2), `usefulLifeYears` (int), `residualValue` (Decimal 15,2, default `0`).
   - `condition` (`BAIK` | `RUSAK_RINGAN` | `RUSAK_BERAT`), `status` (`AKTIF` | `DALAM_PERBAIKAN` | `DIHAPUSKAN`).
   - `unitId` (FK → `units`), `locationId` (FK → `locations`), `holderName`, `notes`, `disposedAt` (nullable), `createdById`, `createdAt`, `updatedAt`.
7. **`asset_requests`** — Pengajuan berjenjang wajib untuk Mutasi, Perbaikan Kerusakan, dan Penghapusan.
   - `id`, `requestNumber` (unik), `type` (`MUTASI` | `PERBAIKAN` | `PENGHAPUSAN`), `assetId` (FK → `assets`).
   - `status` (`MENUNGGU_PERSETUJUAN` | `DISETUJUI` | `DITOLAK` | `DIEKSEKUSI` | `DIBATALKAN`).
   - `requestedById` (FK → `users`), `reason` (text, wajib), `reportedCondition` (opsional).
   - Kolom mutasi: `fromUnitId`, `fromLocationId`, `fromHolder`, `toUnitId`, `toLocationId`, `toHolder`.
   - Persetujuan: `reviewedById` (nullable, **constraint `reviewed_by_id IS NULL OR reviewed_by_id <> requested_by_id`**), `reviewedAt`, `reviewNotes`.
   - Eksekusi: `executedById`, `executedAt`, `executionNotes`.
   - `createdAt`, `updatedAt`.
8. **`asset_mutations`** — Riwayat mutasi sah yang sudah dieksekusi.
   - `id`, `assetId`, **`requestId` (NOT NULL, unik, FK → `asset_requests`)**, `fromUnitId`, `fromLocationId`, `fromHolder`, `toUnitId`, `toLocationId`, `toHolder`, `mutatedAt`, `executedById`, `notes`.
9. **`maintenance_records`** — Jadwal pemeliharaan preventif & riwayat perbaikan.
   - `id`, `assetId`, `requestId` (nullable hanya untuk `TERJADWAL`; wajib terisi untuk `PERBAIKAN`), `type` (`TERJADWAL` | `PERBAIKAN`), `status` (`DIJADWALKAN` | `DALAM_PROSES` | `SELESAI` | `DIBATALKAN`).
   - `scheduledDate`, `completedDate` (nullable), `vendorName` (opsional), `description`, `cost` (Decimal 15,2, default 0), `conditionAfter` (nullable), `handledById`, `createdAt`, `updatedAt`.
10. **`damage_reports`** — Laporan kerusakan dari Staf/Admin.
    - `id`, `assetId`, `reportedById`, `severity` (`RUSAK_RINGAN` | `RUSAK_BERAT`), `description`, `status` (`DILAPORKAN` | `DITINDAKLANJUTI` | `SELESAI`), `verifiedById`, `verifiedAt`, `verificationNotes`, `linkedRequestId` (nullable FK → `asset_requests`), `createdAt`, `updatedAt`.
11. **`audit_logs`** — Jejak audit ***append-only* yang ditegakkan di level PostgreSQL**:
    - `id`, `actorId` (nullable FK → `users` agar CLI pengelola sistem juga dapat mencatat audit dengan `actorLabel`), `actorLabel` (mis. nama/NIP user atau `"SYSTEM_CLI"`), `action` (`ASSET_CREATED`, `ASSET_UPDATED`, `DAMAGE_REPORTED`, `DAMAGE_VERIFIED`, `REQUEST_SUBMITTED`, `REQUEST_APPROVED`, `REQUEST_REJECTED`, `REQUEST_CANCELLED`, `REQUEST_EXECUTED`, `MAINTENANCE_SCHEDULED`, `MAINTENANCE_COMPLETED`, `USER_CREATED`, `USER_ROLE_CHANGED`, `USER_DEACTIVATED`, `USER_LOGIN`, `USER_LOGOUT`), `entityType`, `entityId`, `summary`, `notes`, `metadata` (JSONB — memuat `before` & `after` untuk `ASSET_UPDATED` dan perubahan akun), `ipAddress`, `createdAt`.
    - **Trigger PostgreSQL Wajib (pada migrasi DB):**
      ```sql
      CREATE OR REPLACE FUNCTION prevent_audit_logs_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only: % operation is forbidden', TG_OP;
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER trg_audit_logs_no_update_delete
      BEFORE UPDATE OR DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_logs_mutation();
      ```
    - Tidak ada endpoint API maupun method repository untuk `update` atau `delete` pada `audit_logs`.

---

## 7. Aturan Bisnis Inti

### 7.1 Kode Aset Otomatis (`domain/asset-code.ts`)
- Format: `BAS-{KODE_KATEGORI}-{TAHUN_PEROLEHAN}-{URUTAN_4_DIGIT}` (contoh: `BAS-ELK-2026-0001`).
- Nomor urut dihitung per `(categoryCode, acquisitionYear)` di dalam transaksi database agar bebas duplikasi.

### 7.2 Audit Edit Data Aset (`ASSET_UPDATED`) *(Keputusan Pengguna)*
- Setiap kali `ADMIN_ASET` mengedit data aset (khususnya `acquisitionCost`, `usefulLifeYears`, `residualValue`, `acquisitionDate` yang memengaruhi nilai buku, maupun spesifikasi/nama/merek/catatan), sistem menghitung selisih field (`before` dan `after`) melalui `domain/asset-diff.ts` dan menyimpannya secara atomik di `audit_logs` dengan aksi `ASSET_UPDATED` serta objek `{ before, after, changedFields }` di kolom `metadata`.
- Kolom `unitId`, `locationId`, `holderName`, dan `status = DIHAPUSKAN` dikunci dari edit langsung (hanya dapat berubah melalui eksekusi pengajuan yang disetujui).

### 7.3 QR Code, Scan Kamera HP, & Scanner In-App *(Keputusan Pengguna: 2B + Privasi Ketat)*
- **Token QR Acak:** `crypto.randomBytes(24).toString('base64url')` (192-bit entropy). URL QR: `{APP_URL}/scan/{qrToken}`.
- **Cetak Label QR:** Tampilan `@media print` (satuan & batch) memuat identitas PT Bank Aceh Syariah, QR code, kode aset (`BAS-...`), nama aset, dan unit/lokasi.
- **Dua Jalur Pemindaian:**
  1. **Kamera bawaan HP / Google Lens:** Memindai QR → langsung membuka `{APP_URL}/scan/{qrToken}`.
  2. **Halaman Scanner In-App (`/scan`):** Pemindai kamera langsung di browser (`html5-qrcode`, mendukung kamera belakang HP via HTTPS) + **input kode aset manual** (`BAS-...`) sebagai cadangan. Lookup kode aset manual hanya tersedia bagi pengguna yang sudah login untuk mencegah enumerasi publik.
- **Kontrol Privasi Halaman `/scan/[qrToken]`:**
  - **Belum login (Publik Minimal — Keputusan Pengguna):** Hanya menampilkan **5 field**: **Kode Aset, Nama Aset, Kategori, Kondisi, dan Status**, ditambah tombol *"Masuk untuk Detail Penuh / Lapor Kerusakan"*. **Pemegang Aset, detail Lokasi/Unit, nilai perolehan, penyusutan, nilai buku, dan biaya pemeliharaan disembunyikan sepenuhnya (bahkan tidak dikirim dalam payload SSR/API publik).**
  - **Sudah login:** Menampilkan detail penuh sesuai hak akses peran (termasuk unit/lokasi, pemegang aset, nilai buku, riwayat mutasi/pemeliharaan, dan tombol cepat *Lapor Kerusakan* / *Ajukan Mutasi* untuk `STAF_UNIT` & `ADMIN_ASET`).

### 7.4 Alur Persetujuan Berjenjang Ketat & SoD (`domain/workflow.ts`) *(Keputusan Pengguna: 1A)*
```text
[STAF_UNIT / ADMIN_ASET] --(Ajukan + catatan)--> MENUNGGU_PERSETUJUAN  [audit_logs]
                                                          │
                         ┌────────────────────────────────┴────────────────────────────────┐
                         ▼ (KEPALA_BAGIAN ≠ requester: Tolak + catatan)                    ▼ (KEPALA_BAGIAN ≠ requester: Setujui + catatan)
                      DITOLAK [audit_logs]                                            DISETUJUI [audit_logs]
                                                                                           │
                                                                                           ▼ (ADMIN_ASET: Eksekusi + catatan)
                                                                                      DIEKSEKUSI [audit_logs]
```
- **Guard Ganda:**
  - `ADMIN_ASET` wajib mengajukan ke `KEPALA_BAGIAN` untuk semua Mutasi, Perbaikan Kerusakan, dan Penghapusan.
  - `reviewerId !== requestedById` divalidasi di `domain/workflow.ts`, di use-case, dan di constraint PostgreSQL (`CHECK (reviewed_by_id IS NULL OR reviewed_by_id <> requested_by_id)`).
  - Pemeliharaan preventif/terjadwal (`TERJADWAL`) boleh dikelola langsung oleh `ADMIN_ASET` dan tetap tercatat di `audit_logs`.
- **Dampak Otomatis saat Eksekusi (`DISETUJUI → DIEKSEKUSI`, dalam 1 transaksi DB):**
  - **Mutasi:** Update `assets` (`unitId`, `locationId`, `holderName`) → insert `asset_mutations` (`requestId` wajib) → insert `audit_logs`.
  - **Perbaikan:** Update `assets.status = DALAM_PERBAIKAN` → insert `maintenance_records` (`type: PERBAIKAN`, `status: DALAM_PROSES`, `requestId` wajib) → saat selesai, kembalikan `assets.status = AKTIF`, perbarui `condition = conditionAfter`, dan ubah `damage_reports` tertaut menjadi `SELESAI` → insert `audit_logs`.
  - **Penghapusan:** Update `assets.status = DIHAPUSKAN`, `disposedAt = now()` → ubah `damage_reports` tertaut menjadi `SELESAI` → insert `audit_logs`.

### 7.5 Pemisahan Tugas pada Manajemen Pengguna *(Keputusan Pengguna)*
- Di halaman `/master` (tab Pengguna), `ADMIN_ASET`:
  - **Boleh:** melihat daftar pengguna, membuat akun baru khusus peran **`STAF_UNIT`**, mengubah nama/unit akun `STAF_UNIT`, dan menonaktifkan akun `STAF_UNIT`.
  - **Dilarang (diblokir di `domain/rbac.ts` & API):** membuat, mengaktifkan, atau mengubah peran akun menjadi `KEPALA_BAGIAN` atau `AUDITOR`; menonaktifkan/memodifikasi akun `KEPALA_BAGIAN` atau `AUDITOR`; serta mengubah peran atau menonaktifkan akunnya sendiri.
- Pembuatan, aktivasi, atau perubahan peran akun `KEPALA_BAGIAN`, `AUDITOR`, dan `ADMIN_ASET` dilakukan melalui **skrip CLI pengelola sistem** (`bun run scripts/manage-privileged-user.ts`) atau `prisma/seed.ts` (untuk data dummy awal).
- Seluruh aksi akun (baik dari UI maupun CLI) wajib mencatat `audit_logs`: `USER_CREATED`, `USER_ROLE_CHANGED`, `USER_DEACTIVATED` (dengan `before`/`after` di `metadata`). Menonaktifkan akun otomatis mencabut semua `sessions` aktif pengguna tersebut.

### 7.6 Siklus Hidup Laporan Kerusakan (`damage_reports`)
- `STAF_UNIT` (unitnya) atau `ADMIN_ASET` melaporkan kerusakan → status `DILAPORKAN`, tampil di tab **"Laporan Kerusakan"** pada `/requests` dan badge di detail aset. **`assets.condition` tidak berubah sebelum diverifikasi `ADMIN_ASET`.**
- Saat `ADMIN_ASET` memverifikasi laporan → `assets.condition` diperbarui (dicatat di `audit_logs` dengan `DAMAGE_VERIFIED` beserta `before`/`after`), status laporan menjadi `DITINDAKLANJUTI`, dan Admin dapat langsung membuat pengajuan `PERBAIKAN`/`PENGHAPUSAN` tertaut (`linkedRequestId`) untuk disetujui `KEPALA_BAGIAN`.

### 7.7 Perhitungan Penyusutan Metode Garis Lurus (`domain/depreciation.ts`)
- **Konvensi `elapsedMonths`:** Bulan penuh berdasarkan tanggal perolehan (*anniversary-based*):
  `rawMonths = (asOf.year - acq.year) * 12 + (asOf.month - acq.month) - (asOf.day < acq.day ? 1 : 0)`
  dibatasi pada `[0, usefulLifeYears * 12]`. Bila aset `DIHAPUSKAN`, tanggal akhir berhenti di `min(asOfDate, disposedAt)`.
- **Rumus:** `depreciableBase = max(0, acquisitionCost - residualValue)`, `annualDepreciation = depreciableBase / usefulLifeYears`, `monthlyDepreciation = annualDepreciation / 12`, `accumulatedDepreciation = min(depreciableBase, monthlyDepreciation * elapsedMonths)`, `netBookValue = max(residualValue, acquisitionCost - accumulatedDepreciation)`.

### 7.8 Pelaporan & Ekspor PDF / Excel
- 4 jenis laporan: Daftar Aset per Unit/Cabang (*rollup* induk-divisi), Rekap Kondisi Aset, Laporan Mutasi & Pemeliharaan, dan Laporan Penyusutan Garis Lurus.
- Ekspor PDF (kop resmi PT Bank Aceh Syariah, catatan metode penyusutan, blok tanda tangan) dan Excel (`.xlsx`, kolom numerik Rupiah asli + baris total) tersedia untuk `ADMIN_ASET`, `KEPALA_BAGIAN`, dan `AUDITOR`.

---

## 8. Keamanan & Kesiapan Deployment Produksi *(Keputusan Pengguna)*

1. **Konfigurasi Environment & Reverse Proxy HTTPS:**
   - Validasi `.env` saat startup (`src/infrastructure/config/env.ts`): `DATABASE_URL`, `APP_URL` (HTTPS di produksi), `SESSION_SECRET` (min. 32 karakter), `NODE_ENV`, `TRUST_PROXY` (`true` di belakang Nginx/Caddy/Cloudflare agar IP klien diambil dari `CF-Connecting-IP` / `X-Forwarded-For` dan protokol dari `X-Forwarded-Proto`).
   - `.env` masuk `.gitignore`; `.env.example` disediakan tanpa kredensial asli.
   - HTTP Security Headers di `next.config.ts`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self)`, dan `Strict-Transport-Security` saat produksi HTTPS.
2. **Perlindungan CSRF untuk Seluruh API Mutasi (`POST`/`PUT`/`PATCH`/`DELETE`) *(Keputusan Pengguna)*:**
   - Selain cookie `SameSite=Lax`, setiap endpoint API yang mengubah state (`POST`, `PUT`, `PATCH`, `DELETE`) wajib melewati guard terpusat `src/infrastructure/security/csrf.ts`:
     - Memvalidasi header `Origin` (atau fallback `Referer` bila `Origin` tidak dikirim pada permintaan same-origin tertentu) harus cocok persis (*scheme + host + port*) dengan `APP_URL` atau header `Host` / `X-Forwarded-Host` (saat `TRUST_PROXY=true`).
     - Menolak permintaan lintas-origin atau tanpa header origin/referer yang valid pada request berbasis cookie dengan `403 Forbidden`.
     - Menolak `Content-Type` form sederhana lintas-origin pada endpoint JSON (mewajibkan `application/json` untuk mutasi JSON).
3. **Token QR Acak:** 192-bit CSPRNG (`crypto.randomBytes(24).toString('base64url')`).
4. **Rate Limiting (Login & Scan Publik):**
   - `POST /api/auth/login`: maks **5 gagal / 15 menit** per kombinasi IP + identifier, dan **20 / 15 menit** per IP → `429 Too Many Requests` + `Retry-After`.
   - `GET /scan/[qrToken]` & `GET /api/scan/[qrToken]`: maks **30 permintaan / menit** per IP → `429 Too Many Requests`.
5. **Kebijakan Password & Sesi Aman:**
   - Password minimal 8 karakter wajib huruf besar, huruf kecil, dan angka (`domain/password-policy.ts`); hash **scrypt** dengan salt acak 16-byte & perbandingan *constant-time* (`timingSafeEqual`).
   - Sesi server-side di tabel `sessions` (hash SHA-256), cookie `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure=true` di produksi/HTTPS, masa berlaku 8 jam, langsung dicabut saat logout atau penonaktifan akun.
6. **Data Awal (Dummy Only):**
   - `prisma/seed.ts` hanya berisi data contoh fiktif (1 Kantor Pusat + 3 Divisi, 1 Kantor Cabang Banda Aceh, 4 kategori aset, 4 akun uji per peran, dan ~14 sampel aset dummy beserta riwayat contoh).

---

## 9. Arah Visual & Design System (UI/UX Pro Max + Bank Aceh Syariah)

- **Palet Warna (Light Mode Enterprise Syariah Banking — WCAG 2.2 AA ≥ 4.5:1):**
  - `--color-brand-primary`: `#006B3F` (hover `#005230`), `--color-brand-accent`: `#A16207`
  - `--color-bg-canvas`: `#F8FAFC`, `--color-bg-surface`: `#FFFFFF`, `--color-border`: `#E2E8F0`
  - `--color-text-primary`: `#0F172A`, `--color-text-secondary`: `#475569`
  - Status semantik selalu memakai teks + ikon **Lucide React** (zero emoji): Emerald (`#047857`), Amber (`#B45309`), Red (`#B91C1C`).
- **Tipografi (`Financial Trust`):** **IBM Plex Sans** (UI/heading) + **IBM Plex Mono** (`tabular-nums` untuk kode aset & nominal Rupiah).
- **Peta Halaman:** `/login`, `/scan`, `/scan/[qrToken]`, `/` (Dasbor), `/assets`, `/assets/[id]`, `/requests`, `/maintenance`, `/reports`, `/master`, `/audit-logs`.

---

## 10. Strategi Kualitas & Pengujian

- **TDD (`test-driven-development`):** Seluruh modul domain di `src/domain/` (`depreciation.ts`, `asset-code.ts`, `workflow.ts`, `rbac.ts`, `asset-diff.ts`, `password-policy.ts`) dan guard keamanan (`csrf.ts`, `rate-limit.ts`) dibangun dengan siklus Red-Green-Refactor menggunakan `bun test`.
- **Integration & DB Trigger Verification:** Verifikasi langsung bahwa `UPDATE` dan `DELETE` pada `audit_logs` ditolak oleh trigger PostgreSQL, dan constraint `reviewed_by_id <> requested_by_id` aktif di DB.
- **E2E (`webapp-testing`):** Verifikasi alur lengkap di browser menggunakan Playwright untuk ke-4 peran, scan QR publik vs login, persetujuan berjenjang ketat, penyusutan, dan ekspor PDF/Excel.
