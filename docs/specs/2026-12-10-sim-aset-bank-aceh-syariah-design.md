# Dokumen Desain — Sistem Informasi Manajemen Aset Berbasis Web PT Bank Aceh Syariah

**Judul Proyek:** Rancang Bangun Sistem Informasi Manajemen Aset Berbasis Web pada PT Bank Aceh Syariah untuk Pencatatan, Pemantauan, dan Pelaporan Aset Secara Terintegrasi  
**Tanggal:** 2026-12-10 (Revisi v2: 2026-12-12 — Multi-Cabang, KCP, 10 Peran, Persetujuan 2-Tahap KCP, Foto Aset Aman, & Penyeragaman Layout)  
**Status:** Disetujui (Fase 1 Task 1–10 Selesai; Fase 2 Task 11–16 Disetujui dengan Revisi Handoff & Aktivasi)  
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
- **Tidak mencakup** seluruh cabang provinsi secara operasional langsung pada data awal — data contoh (dummy) mencakup **1 Kantor Pusat (dengan divisi) dan 2 Kantor Cabang yang masing-masing memiliki 1 KCP** untuk memverifikasi isolasi antarcabang dan alur persetujuan KCP.
- **Tidak mencakup** aplikasi mobile native (iOS/Android); pemindaian QR berjalan di browser mobile responsif (HTTPS).
- **Tidak mencakup** unggahan dokumen/lampiran biner umum (PDF/Word/multi-file); unggahan biner **hanya** untuk **1 foto identifikasi visual per aset** dengan re-encoding server-side ketat.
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

---

## 11. Revisi v2 — Multi-Cabang & KCP, Peran Cabang, Alur Persetujuan 2-Tahap, Foto Aset, & Penyeragaman Layout

Bagian ini melengkapi (secara *additive* dan kompatibel ke belakang) Bagian 1–10 untuk cakupan **Task 11 s.d. Task 16**. Seluruh perubahan skema database bersifat **aditif** (migrasi baru tanpa mengubah migrasi lama) dan tetap menegakkan hak minimal role aplikasi `asset_bank_app` serta trigger *append-only* pada `audit_logs`.

### 11.1 Penyeragaman Layout Halaman (`Daftar Aset` & `Laporan & Ekspor`)
1. **Komponen Layout Seragam (`PageContainer` & `PageHeader`):**
   - Seluruh halaman terproteksi (`/`, `/assets`, `/assets/[id]`, `/requests`, `/maintenance`, `/reports`, `/master`, `/audit-logs`) menggunakan komponen bersama `PageContainer` dan `PageHeader` (judul, subjudul kontekstual scope unit/cabang, serta slot aksi utama di kanan) sehingga lebar kontainer, jarak vertikal, dan hierarki tipografi seragam.
2. **Halaman Daftar Aset (`/assets`):**
   - **Kartu Ringkasan Horizontal:** Grid horizontal (`grid-cols-2 lg:grid-cols-4`) menampilkan metrik ringkas sesuai filter & scope pengguna (Total Aset, Kondisi Baik/Aktif, Perlu Perhatian/Perbaikan, Total Nilai Buku).
   - **Toolbar Filter Ringkas & Dapat Dilipat:** Satu baris utama (pencarian cepat + filter utama + tombol *Filter Lanjutan* / *Collapsible Panel* pada layar sempit/sedang + tombol *Reset Filter*) sehingga tidak memanjang ke bawah.
   - **Tabel Terpaginasi dengan Header Sticky:** Paginasi terkontrol (`10` / `20` / `50` baris per halaman, navigasi halaman, indikator jumlah baris) di dalam area scroll vertikal berbatas dengan `<thead class="sticky top-0 z-10">`.
3. **Halaman Laporan & Ekspor (`/reports`):**
   - **Laporan Berbasis Tab Horizontal:** 4 laporan utama disajikan dalam tab horizontal (`Daftar Aset per Unit`, `Rekap Kondisi`, `Mutasi & Pemeliharaan`, `Penyusutan Garis Lurus`) — bukan bagian yang menumpuk ke bawah. Pada tab *Mutasi & Pemeliharaan*, tersedia filter/sub-tab *Semua / Mutasi / Pemeliharaan* agar tetap ringkas.
   - **Kartu Ringkasan Horizontal:** Grid 3–4 kartu KPI ringkasan tepat di atas tabel laporan (menyesuaikan tab laporan aktif).
   - **Filter Satu Baris & Aksi Ekspor Terintegrasi:** Filter laporan ringkas dalam satu baris (collapsible di HP), tombol *Unduh PDF* & *Unduh Excel* terpasang di header/bar kontrol.
   - **Tabel Terpaginasi & Header Sticky:** Menampilkan paginasi dan header sticky agar nyaman pada viewport desktop **`1366×768`** maupun layar HP (**`375×812`**) tanpa scroll halaman berlebihan atau overflow horizontal.
4. **Tampilan Responsif Otomatis Lintas Perangkat (Dikerjakan di Task 16 — Tanpa Mengubah Desain Visual Desktop):**
   - Website menyesuaikan tampilan otomatis berdasarkan ukuran layar (HP, tablet, laptop, monitor besar) **tanpa mengubah identitas visual yang sudah ada** (warna, tipografi, komponen, ikon, dan alur halaman tetap sama; hanya penataan/layout di layar lebih kecil yang beradaptasi).
   - **a. Mobile-First & Safe-Area:** Pendekatan mobile-first dengan breakpoint fluid (`sm`/`md`/`lg`/`xl`), viewport meta yang benar (`width=device-width, initial-scale=1, viewport-fit=cover`), dan padding `safe-area` (`env(safe-area-inset-*)`) pada HP ber-notch/gesture bar.
   - **b. Sidebar / Drawer Aksesibel:** Sidebar menjadi drawer yang dapat dibuka/ditutup di layar kecil (aksesibel via keyboard, tutup dengan tombol `Esc` dan tap di luar backdrop), dan tetap sidebar permanen di layar besar (`lg:` ke atas).
   - **c. Tabel Anti-Overflow Halaman:** Tabel (aset, pengajuan, laporan, audit log, master) tidak boleh membuat halaman bergeser ke samping (`scrollWidth <= clientWidth`). Di layar kecil, gunakan scroll horizontal di dalam kontainer tabel atau tampilan kartu bertumpuk, dengan kolom terpenting tetap terlihat dan aksi utama mudah dijangkau.
   - **d. Susunan Adaptif:** Form, filter, tab, dialog, dan kartu ringkasan menyusun diri menjadi 1 kolom di HP, 2 kolom di tablet, dan susunan penuh di desktop.
   - **e. Target Sentuh & Input iOS:** Target sentuh minimal **44×44 px** pada perangkat sentuh, dan ukuran font input minimal **16 px** (`text-base` di mobile) agar Safari iOS tidak melakukan auto-zoom saat mengetik.
   - **f. Optimasi Mobile `/scan` & `/scan/[qrToken]`:** Kamera in-app mengisi lebar layar, foto aset dan 5 field inti terbaca jelas tanpa perlu zoom.
   - **g. Cetak & Ekspor Tidak Berubah:** Cetak label QR (`@media print`) dan ekspor PDF/Excel tetap utuh tanpa regresi.
   - **Verifikasi Wajib Task 16:** Ambil screenshot baseline desktop (`1366×768` & `1920×1080`) sebelum perubahan Task 16 untuk seluruh halaman utama (`/login`, `/`, `/assets`, `/assets/[id]`, `/requests`, `/maintenance`, `/reports`, `/master`, `/audit-logs`, `/scan`), bandingkan ulang setelah selesai (desktop tidak boleh berubah selain perbaikan layout panjang `/assets` & `/reports`), serta tambahkan test Playwright di **5 viewport** (`360×640`, `390×844`, `768×1024`, `1366×768`, `1920×1080`) yang memverifikasi `scrollWidth <= clientWidth`, menu navigasi dapat dibuka, dan aksi utama tiap halaman dapat diklik.

### 11.2 Hierarki Unit (`KCP`) & Isolasi Data Antarcabang (Anti-IDOR)
1. **Tipe Unit Baru (`UnitType`):**
   - Enum `UnitType` ditambah nilai **`KCP`** (*Kantor Cabang Pembantu*) di samping `KANTOR_PUSAT`, `KANTOR_CABANG`, dan `DIVISI`.
   - Aturan hierarki (maksimal 1 tingkat induk–anak):
     - `KANTOR_PUSAT` → anak bertipe `DIVISI` (`parentUnitId = KP.id`).
     - `KANTOR_CABANG` → anak bertipe `KCP` (`parentUnitId = KC.id`).
     - Unit bertipe `KCP` **wajib** memiliki `parentUnitId` yang merujuk ke unit bertipe `KANTOR_CABANG`.
2. **Resolver Scope Terpusat (`src/application/scope/branch-scope.ts`):**
   - **Global (Seluruh Bank):** `ADMIN_ASET`, `KEPALA_BAGIAN`, `AUDITOR`.
   - **Scope Kantor Pusat (`KP` + seluruh `DIVISI`):** `KASIE_UMUM` / `KASIE_OPERASIONAL` yang ditempatkan di `KANTOR_PUSAT` atau `DIVISI`.
   - **Scope Cabang (`KC` + seluruh `KCP` di bawahnya):** `ADMIN_CABANG`, `KEPALA_CABANG`, `KASIE_UMUM` (Cabang), `KASIE_OPERASIONAL` (Cabang), serta `STAF_UNIT` di `KANTOR_CABANG`.
   - **Scope Unit Tunggal:** `KEPALA_KCP` & `STAF_KCP` (hanya KCP tempat bertugas), serta `STAF_UNIT` di `DIVISI` (hanya divisinya).
3. **Pencegahan IDOR Lintas Cabang:**
   - Seluruh endpoint API (`assets`, `assets/[id]`, `assets/[id]/qr`, `assets/[id]/photo`, `users`, `users/[id]`, `requests`, `requests/[id]/*`, `damage-reports`, `damage-reports/[id]/*`, `maintenance`, `maintenance/[id]`, `lookups`, `dashboard`, `reports`, `reports/export`, `audit-logs`, `scan/lookup`) **wajib** mengevaluasi scope cabang/unit pengguna di server sebelum mengembalikan atau memutasi data.
   - Pengguna Cabang A yang mencoba mengakses/mengekspor/mengubah data Cabang B (atau KCP milik Cabang B) melalui parameter query (`?unitId=...`) maupun ID langsung wajib ditolak dengan **`403 Forbidden`** (sebelum kebocoran eksistensi data).

### 11.3 Peran Baru, Kuota Akun Aktif, & Pemisahan Tugas Cabang
1. **10 Peran Pengguna (`UserRole`):**
   - **Peran Kantor Pusat / Eksisting:** `ADMIN_ASET`, `KEPALA_BAGIAN`, `AUDITOR`, `STAF_UNIT`.
   - **Peran Baru (Cabang, KCP, & Seksi):** `ADMIN_CABANG`, `KASIE_UMUM`, `KASIE_OPERASIONAL`, `KEPALA_CABANG`, `KEPALA_KCP`, `STAF_KCP`.
2. **Status Aktivasi Akun (`UserAccountStatus`) & Pergantian Pejabat Tanpa Kekosongan:**
   - Kolom aditif pada `users`: `accountStatus` (`AKTIF` default | `MENUNGGU_AKTIVASI` | `NONAKTIF`), `createdById` (nullable FK → `users.id`), `activatedById` (nullable FK → `users.id`), `activatedAt` (nullable).
   - Hanya akun dengan `accountStatus = AKTIF` dan `isActive = true` yang dapat login (akun `MENUNGGU_AKTIVASI` ditolak login).
   - Akun **`KEPALA_CABANG`** dan **`KEPALA_KCP`** yang dibuat oleh `ADMIN_CABANG` otomatis berstatus **`MENUNGGU_AKTIVASI`** (`isActive = false`) dan **boleh berdampingan** dengan pejabat lama yang masih `AKTIF` (tanpa kekosongan jabatan).
   - Saat **Admin Pusat (`ADMIN_ASET`)** atau CLI `scripts/manage-privileged-user.ts` mengaktifkan akun `KEPALA_CABANG`/`KEPALA_KCP` baru:
     - Guard **aktivator ≠ pembuat akun** (`activatedById <> createdById`) ditegakkan di domain, API, dan DB constraint (`chk_users_activator_not_creator`).
     - **Pejabat lama yang masih `AKTIF` otomatis dinonaktifkan** (`accountStatus = NONAKTIF`, `isActive = false`) dan **seluruh sesi aktifnya dicabut** (`UPDATE sessions SET revoked_at = NOW()`) dalam **satu transaksi DB atomik** yang sama.
     - Pencatatan `USER_ACTIVATED` (dan `USER_DEACTIVATED` bila ada pejabat lama yang digantikan) ditulis ke `audit_logs` dengan `scopeUnitId` & `scopeBranchId` cabang terkait.
   - Pengajuan yang sedang berjalan diarahkan ke **peran + unit**, bukan ke nama/ID orang tertentu, sehingga pergantian pejabat tidak membuat antrean pengajuan macet.
3. **Partial Unique Indexes di PostgreSQL (Kuota Akun Aktif per Unit):**
   - `uq_users_one_active_admin_cabang_per_unit`: maks **1** `ADMIN_CABANG` aktif per `KANTOR_CABANG` (`WHERE role = 'ADMIN_CABANG' AND account_status = 'AKTIF' AND is_active = true`).
   - `uq_users_one_active_kepala_cabang_per_unit`: maks **1** `KEPALA_CABANG` aktif per `KANTOR_CABANG` (`WHERE role = 'KEPALA_CABANG' AND account_status = 'AKTIF' AND is_active = true`).
   - `uq_users_one_active_kepala_kcp_per_unit`: maks **1** `KEPALA_KCP` aktif per `KCP` (`WHERE role = 'KEPALA_KCP' AND account_status = 'AKTIF' AND is_active = true`).
   - `uq_users_one_active_staf_kcp_per_unit`: maks **1** `STAF_KCP` aktif per `KCP` (`WHERE role = 'STAF_KCP' AND account_status = 'AKTIF' AND is_active = true`).
   - Karena indeks hanya berlaku untuk `account_status = 'AKTIF' AND is_active = true`, akun baru `MENUNGGU_AKTIVASI` dapat berdampingan dengan pejabat lama yang masih `AKTIF`.
   - Validasi penempatan unit: `ADMIN_CABANG` & `KEPALA_CABANG` wajib pada `KANTOR_CABANG`; `KEPALA_KCP` & `STAF_KCP` wajib pada `KCP`.
4. **Matriks Hak & Batasan `ADMIN_CABANG`:**
   - **Boleh:**
     - CRUD aset, edit non-mutasi (audit diff `ASSET_UPDATED`), cetak QR, unggah/ganti foto aset — **khusus untuk cabangnya dan KCP di bawahnya**.
     - Membuat akun `KEPALA_CABANG` baru (status `MENUNGGU_AKTIVASI`) dan menonaktifkan `KEPALA_CABANG` lama di cabangnya (pergantian jabatan; otomatis mencabut sesi aktif pejabat lama).
     - Membuat akun `KEPALA_KCP` baru (status `MENUNGGU_AKTIVASI`) dan menonaktifkan `KEPALA_KCP` lama pada KCP di bawah cabangnya.
     - Membuat (langsung `AKTIF`), mengubah nama/penempatan KCP, mengaktifkan, dan menonaktifkan maks 1 `STAF_KCP` aktif per KCP di bawah cabangnya.
     - Mengeksekusi pengajuan berstatus `DISETUJUI` dan mengelola pemeliharaan preventif `TERJADWAL` di scope cabangnya + KCP bawahannya.
     - Melihat **Laporan & Ekspor (PDF/Excel)** serta **Log Audit** khusus cabangnya dan KCP di bawahnya.
   - **Dilarang (`403 Forbidden`):**
     - Membuat, mengaktifkan, mengubah, atau menonaktifkan `ADMIN_CABANG`, `ADMIN_ASET`, `AUDITOR`, `KEPALA_BAGIAN`, `KASIE_UMUM`, maupun `KASIE_OPERASIONAL` (akun `ADMIN_CABANG` hanya dibuat oleh `ADMIN_ASET` atau CLI; akun `KASIE_*`, `KEPALA_BAGIAN`, `AUDITOR`, `ADMIN_ASET` lewat CLI/seed).
     - Mengubah peran atau menonaktifkan akunnya sendiri.
     - Menyetujui/menolak pengajuan mana pun (*bukan approver*).
     - Melihat atau mengakses aset, pengguna, pengajuan, laporan, maupun log audit milik Kantor Pusat atau cabang lain.
5. **Scope Cabang pada `audit_logs` (Tetap Append-Only):**
   - Tambah kolom aditif nullable pada `audit_logs`:
     - `scope_unit_id` (`scopeUnitId`, FK → `units.id`): unit spesifik tempat aktivitas/entitas berada.
     - `scope_branch_id` (`scopeBranchId`, FK → `units.id`): unit cabang induk (`KANTOR_CABANG` untuk Cabang/KCP; `KANTOR_PUSAT` untuk KP/Divisi).
   - Helper `resolveAuditScope(prisma, unitId)` dipanggil pada setiap penulisan `audit_logs` agar kedua kolom terisi konsisten.
   - Trigger `BEFORE UPDATE OR DELETE` dan `BEFORE TRUNCATE` pada `audit_logs` serta hak terbatas `asset_bank_app` (`SELECT, INSERT` saja) **tidak berubah sama sekali**.
   - `ADMIN_CABANG` (dan `KEPALA_CABANG`) saat membuka `/api/audit-logs` hanya menerima baris dengan `scopeBranchId = user.branchId` (log Admin Pusat, log sistem global, dan log cabang lain disembunyikan penuh di server).
   - Semua operasi akun (`USER_CREATED`, `USER_PENDING_ACTIVATION`, `USER_ACTIVATED`, `USER_ROLE_CHANGED`, `USER_DEACTIVATED`) wajib tercatat di `audit_logs` beserta `scopeUnitId` & `scopeBranchId` unit target.

### 11.4 Alur Persetujuan Berjenjang Baru (1-Tahap & 2-Tahap KCP)
Tabel penentuan penyetuju & eksekutor berdasarkan lokasi aset, pengaju, dan jenis pengajuan:

| Asal Aset / Pengaju | Jenis Pengajuan / Laporan | Tahap 1 (Review) | Tahap 2 (Persetujuan Akhir) | Eksekutor |
| :--- | :--- | :--- | :--- | :--- |
| **KCP (`STAF_KCP`)** | Laporan Kerusakan (`damage_reports`) & Perbaikan/Pemeliharaan (`PERBAIKAN` / `PEMELIHARAAN`) | **`KEPALA_KCP`** (KCP yang sama) | **`KASIE_UMUM`** (Cabang induk) | **`ADMIN_CABANG`** (Cabang induk) |
| **Cabang (`KANTOR_CABANG`)** | Laporan Kerusakan & Perbaikan/Pemeliharaan (`PERBAIKAN` / `PEMELIHARAAN`) | — *(1 tahap)* | **`KASIE_UMUM` atau `KASIE_OPERASIONAL`** (Cabang yang sama; salah satu cukup) | **`ADMIN_CABANG`** (Cabang yang sama) |
| **Kantor Pusat (`KP`/`DIVISI`)** | Laporan Kerusakan & Perbaikan/Pemeliharaan (`PERBAIKAN` / `PEMELIHARAAN`) | — *(1 tahap)* | **`KASIE_UMUM` atau `KASIE_OPERASIONAL`** (Kantor Pusat; salah satu cukup) | **`ADMIN_ASET`** (Kantor Pusat) |
| **Cabang / KCP** | **Mutasi (`MUTASI`)** & **Penghapusan (`PENGHAPUSAN`)** *(dalam scope cabang)* | — *(1 tahap)* | **`KEPALA_CABANG`** (Cabang induk) | **`ADMIN_CABANG`** (Cabang induk) |
| **Kantor Pusat** *(atau mutasi lintas cabang)* | **Mutasi (`MUTASI`)** & **Penghapusan (`PENGHAPUSAN`)** | — *(1 tahap)* | **`KEPALA_BAGIAN`** (Kantor Pusat) | **`ADMIN_ASET`** (Kantor Pusat) |

- **Status Workflow Baru (Aditif pada `RequestStatus`):**
  - Alur 2-tahap KCP: `MENUNGGU_PERSETUJUAN_TAHAP_1` → *(disetujui `KEPALA_KCP`)* → `MENUNGGU_PERSETUJUAN_TAHAP_2` → *(disetujui `KASIE_UMUM` cabang induk)* → `DISETUJUI` → *(dieksekusi `ADMIN_CABANG`)* → `DIEKSEKUSI`. Penolakan di Tahap 1 maupun Tahap 2 mengunci status menjadi `DITOLAK`.
  - Alur 1-tahap: `MENUNGGU_PERSETUJUAN` → `DISETUJUI` / `DITOLAK` → `DIEKSEKUSI`.
- **Tampilan Antrean `KASIE_UMUM` Cabang:**
  - Setiap pengajuan dari KCP pada daftar antrean `KASIE_UMUM` wajib menampilkan secara jelas: **unit KCP asal**, **nama `STAF_KCP` yang mengajukan**, serta **nama `KEPALA_KCP` yang menyetujui Tahap 1** beserta waktu dan catatan persetujuan Tahap 1.
- **Aturan SoD & Constraint DB Tambahan:**
  - `stage1_reviewed_by_id <> requested_by_id`
  - `reviewed_by_id <> requested_by_id`
  - `reviewed_by_id <> stage1_reviewed_by_id`
  - `executed_by_id <> reviewed_by_id` dan `executed_by_id <> stage1_reviewed_by_id`
  - Setiap transisi menggunakan *atomic compare-and-swap* (`UPDATE ... WHERE id = ? AND status = ?`) yang menolak `409 Conflict` pada konkurensi, dan menulis `audit_logs` pada tiap tahap (`REQUEST_STAGE1_APPROVED`, `REQUEST_STAGE1_REJECTED`, `REQUEST_APPROVED`, `REQUEST_REJECTED`, `REQUEST_EXECUTED`).

### 11.5 Foto Aset & Tampilan pada Scan QR Publik (`/scan/[qrToken]`)
1. **Kolom DB Aditif pada `assets`:**
   - `photo_storage_key` (`String?`, nama file acak kriptografis 32-hex + `.webp`), `photo_mime_type` (`String?`), `photo_updated_at` (`DateTime?`).
2. **Keamanan Unggahan Foto (`POST /api/assets/[id]/photo`):**
   - Hanya `ADMIN_ASET` (global) dan `ADMIN_CABANG` (scope cabangnya + KCP bawahannya); wajib lolos CSRF `Origin`/`Host`.
   - Format yang diizinkan: **JPEG, PNG, WebP** dengan ukuran maksimal **2 MB** (`2.097.152` byte).
   - **Validasi Magic Bytes biner:** verifikasi header biner asli (`FF D8 FF` untuk JPEG, `89 50 4E 47 0D 0A 1A 0A` untuk PNG, `RIFF....WEBP` untuk WebP); **menolak SVG, HTML, atau file bermuka ganda** dengan `400 Bad Request`.
   - **Re-encoding Server-Side (`sharp`):** auto-orientasi (`rotate()`), pengecilan ukuran proporsional (maks lebar/tinggi `1200px`, *withoutEnlargement*), konversi penuh ke `WebP` (kualitas `82`) sehingga seluruh **metadata EXIF, GPS, kamera, dan profil teks berbahaya terhapus total**.
   - **Penyimpanan Privat & Operasional Backup:** file disimpan dengan nama acak kriptografis di luar folder `public/` (dikonfigurasi lewat `UPLOAD_DIR`, default `./storage/asset-photos`, bukan static public asset), dengan validasi path anti-traversal. Folder `UPLOAD_DIR` wajib ditempatkan pada **volume/penyimpanan persisten**, disertakan dalam panduan backup & checklist deploy di `README.md` (selain `pg_dump`), serta dilengkapi catatan operasional bahwa karena foto tampil di halaman `/scan/[qrToken]` publik, foto **hanya boleh memperlihatkan fisik perangkat** (tanpa layar login, interior ruangan sensitif, atau data rahasia).
   - Setiap unggah/ganti foto mencatat `ASSET_PHOTO_UPDATED` di `audit_logs`.
3. **Penyajian Foto & Halaman `/scan/[qrToken]`:**
   - Route publik `GET /api/scan/[qrToken]/photo`: memakai **rate limiter yang sama** dengan scan publik (**30 req/menit per IP**), anti-enumerasi `404` identik bila token tidak valid/tidak ditemukan/tanpa foto, header `Content-Type: image/webp`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, dan `Cache-Control: private, max-age=300`.
   - Route terautentikasi `GET /api/assets/[id]/photo`: memeriksa sesi & scope cabang/unit sebelum menyajikan foto (`403` untuk lintas cabang).
   - Payload publik `/scan/[qrToken]` & `/api/scan/[qrToken]` tetap ketat: hanya **5 field inti** (`assetCode`, `name`, `categoryName`, `condition`, `status`) ditambah `hasPhoto` & `photoUrl` (`/api/scan/[qrToken]/photo` jika ada foto) — **nol data sensitif tambahan** (tanpa pemegang, unit/lokasi, maupun nilai finansial). Bila belum ada foto, ditampilkan placeholder visual bersih berikon Lucide.
   - `prisma/seed.ts` menyertakan foto contoh dummy (dihasilkan sebagai WebP valid) untuk sampel aset.

### 11.6 Data Seed Multi-Cabang & Strategi Pengujian v2
- **Seed Dummy (`prisma/seed.ts`):** 1 Kantor Pusat (`KP` + `KP-UMUM`, `KP-TI`, `KP-OPS`), **2 Kantor Cabang** (`KC-BNA` dan `KC-LSM`), masing-masing dengan **1 KCP** (`KCP-LMN` di bawah `KC-BNA`, `KCP-KRU` di bawah `KC-LSM`), aset dummy dengan foto contoh, serta akun uji untuk seluruh 10 peran (termasuk akun di kedua cabang dan kedua KCP).
- **Cakupan Pengujian Baru (TDD — `asset_bank_test`):**
  - Isolasi antarcabang: aset, pengguna, pengajuan, laporan kerusakan, pemeliharaan, audit log (`scopeBranchId`), dan ekspor PDF/Excel (`KC-BNA` tidak dapat mengakses data `KC-LSM` baik lewat daftar maupun ID langsung).
  - Partial unique index untuk `ADMIN_CABANG`, `KEPALA_CABANG`, `KEPALA_KCP`, dan `STAF_KCP`.
  - Batas hak `ADMIN_CABANG` & siklus `MENUNGGU_AKTIVASI` oleh Admin Pusat.
  - Alur persetujuan 2-tahap KCP (`STAF_KCP` → `KEPALA_KCP` → `KASIE_UMUM` cabang + informasi Kepala KCP & Staf KCP → `ADMIN_CABANG` eksekusi) serta 1-tahap Kasie (kerusakan/pemeliharaan Cabang & Pusat) vs Kepala (Mutasi & Penghapusan).
  - Unggah foto (magic bytes, tolak SVG, batas 2 MB, hapus EXIF/GPS, rate limit route foto scan, placeholder, privasi 5 field + foto).
  - E2E Playwright mencakup responsivitas layout 5 viewport (`360×640`, `390×844`, `768×1024`, `1366×768`, `1920×1080`), isolasi antarcabang, workflow KCP 2-tahap, pergantian pejabat + aktivasi akun, dan foto aset pada `/scan/[qrToken]` di HP.

---

## 12. Review Akhir Implementasi vs Desain (Keamanan, Segregation of Duties, Perbedaan, & Batasan)

Review menyeluruh dilakukan setelah seluruh Task 1–16 selesai dan diverifikasi pada `asset_bank_test`.

### 12.1 Verifikasi Kepatuhan Keamanan & Segregation of Duties
- **Isolasi Antarcabang Terpusat & Anti-IDOR:** Seluruh query/repository API & halaman SSR menggunakan satu resolver tunggal (`src/application/scope/branch-scope.ts`: `getRequestScope`, `buildScopeFilter`, `resolveScopedUnitFilter`, `scopeNotFoundResponse`). Akses langsung lintas cabang via ID, query filter, maupun ekspor diblokir dan teruji otomatis.
- **Pemisahan Tugas (SoD) & Constraint DB:**
  - `chk_asset_requests_reviewer_not_requester`, `chk_asset_requests_executor_not_reviewer`, `chk_asset_requests_stage1_not_requester`, `chk_asset_requests_stage2_not_stage1`, `chk_asset_requests_executor_not_stage1`, `chk_users_activator_not_creator`, dan `chk_maintenance_perbaikan_requires_request` aktif di PostgreSQL.
  - Partial unique index hanya untuk status aktif (`uq_users_one_active_admin_cabang_per_unit`, `uq_users_one_active_kepala_cabang_per_unit`, `uq_users_one_active_kepala_kcp_per_unit`, `uq_users_one_active_staf_kcp_per_unit`) memungkinkan pergantian pejabat tanpa kekosongan melalui status `MENUNGGU_AKTIVASI` + transisi atomik saat aktivasi (`USER_ACTIVATED`).
- **Role DB Terbatas & `audit_logs` Append-Only:** Aplikasi berjalan dengan `asset_bank_app` (non-owner, tanpa `DELETE`/`TRUNCATE`/DDL; `audit_logs` hanya `SELECT`/`INSERT` + 2 trigger `BEFORE UPDATE OR DELETE` & `BEFORE TRUNCATE`). Log lama dengan `scope_branch_id IS NULL` hanya terlihat oleh peran pusat global (`ADMIN_ASET`, `KEPALA_BAGIAN`, `AUDITOR`).
- **CSRF, Sesi, & Konkurensi:** Semua endpoint mutasi JSON memvalidasi `Origin`/`Host` + `Content-Type: application/json` (`POST /api/assets/[id]/photo` memvalidasi `Origin`/`Host` + `multipart/form-data`, menolak non-multipart dengan `415`). Sesi dicabut via `UPDATE revoked_at`. Transisi status workflow memakai CAS atomik (`UPDATE ... WHERE id = ? AND status = ?`, mengembalikan `409 Conflict` saat balapan).
- **Keamanan Foto Aset & Scan QR Publik:** Pembatasan body `<= 2 MB` langsung di level stream sebelum buffering memori (`413`), *magic bytes* ketat JPEG/PNG/WebP (tolak SVG/ekstensi palsu/corrupt/`>25 MP` bomb dengan pesan error seragam), re-encode `sharp` ke WebP tanpa EXIF/GPS, penyimpanan privat `UPLOAD_DIR` di luar `public/` dengan kunci acak 32-hex + anti path traversal + hapus file lama saat ganti foto, dan penyajian publik berbasis `qrToken` dengan rate limit `30/menit/IP`.

### 12.2 Perbedaan Desain Awal vs Implementasi Aktual (Termasuk Pembatasan yang Disengaja)
1. **Status HTTP Anti-Enumerasi Lintas Cabang (`404` vs `403`):**
   - Beberapa bagian desain awal menyebut `403 Forbidden` untuk akses ID lintas cabang; pada implementasi akhir, **seluruh endpoint berbasis ID langsung** (`/api/assets/[id]`, `/api/assets/[id]/qr`, `/api/assets/[id]/photo`, `/api/master/users/[id]`, `/api/requests/[id]/*`, `/api/damage-reports/[id]/verify`, `/api/maintenance/[id]`, dan halaman SSR `/assets/[id]`) **sengaja mengembalikan `404` dengan payload identik** antara "ID tidak ada" dan "ID di luar scope cabang" untuk mencegah enumerasi/tebakan ID. Sementara itu, **filter query/ekspor berbasis `unitId`** (`/api/assets?unitId=...`, `/api/reports?unitId=...`, `/api/reports/export?unitId=...`) mengembalikan **`403` dengan payload identik** antara unit tidak ada dan unit di luar scope.
2. **Batas Ekspor Baris Disesuaikan untuk Server RAM Terbatas:**
   - Pada implementasi Fase 1 batas ekspor sempat disetel `5000` baris; pada penutup Tahap 16C batas diperketat menjadi **`1000` baris untuk PDF** (`MAX_PDF_EXPORT_ROWS`) dan **`2000` baris untuk Excel** (`MAX_EXCEL_EXPORT_ROWS`), disertai rate limit ganda (`15 ekspor/menit` per user dan `30 ekspor/menit` per IP) agar aman pada server Debian berspesifikasi kecil (Intel Celeron, RAM ~1,8 GiB).
3. **Paginasi Sisi Server pada Daftar Utama (`max pageSize = 100`):**
   - `GET /api/assets`, `GET /api/requests`, `GET /api/reports`, dan `GET /api/audit-logs` menerapkan paginasi sisi server dengan batas maksimum `pageSize = 100` (`400 Bad Request` bila `> 100`), sementara `GET /api/reports/export` tetap mengekspor seluruh dataset terfilter (hingga batas cap ekspor).
4. **Pembatasan Media yang Disengaja:**
   - Unggah media dibatasi khusus untuk foto profil aset (1 foto WebP per aset). Lampiran bebas pada laporan kerusakan atau pengajuan tetap tidak disediakan untuk menjaga permukaan serangan unggahan tetap minimal.
5. **Output Next.js Standalone untuk Deployment Docker:**
   - `next.config.ts` mengaktifkan `output: "standalone"` bersama `serverExternalPackages: ["sharp"]` agar image Docker produksi ringan dan dapat di-build di luar server target.

### 12.3 Batasan yang Diketahui (*Known Limitations*)
1. **Ketergantungan Tahap 2 KCP pada Jabatan `KASIE_UMUM` Cabang Induk:** Persetujuan Tahap 2 untuk laporan kerusakan dan permintaan pemeliharaan dari KCP hanya dapat dilakukan oleh `KASIE_UMUM` cabang induk. Karena skema mengizinkan lebih dari satu akun `KASIE_UMUM` pada cabang yang sama, operasional produksi disarankan memastikan prosedur pelimpahan/akun `KASIE_UMUM` pengganti bila pejabat utama sedang cuti atau berhalangan.
2. **Rate Limiter Berbasis Memori Proses (Single Instance):** Rate limiting login (`5/15 menit`), scan QR & foto publik (`30/menit/IP`), unggah foto (`20/menit/user`), dan ekspor (`15/menit/user`, `30/menit/IP`) tersimpan di memori proses Node.js, sehingga hanya berlaku akurat untuk **deployment satu instance/container**. Bila suatu saat diskalakan ke multi-instance, pindahkan state rate limit ke Redis atau terapkan pula batas pada reverse proxy/Cloudflare.
3. **Verifikasi Kamera Scanner QR di HP Nyata:** Pemindaian kamera in-app (`html5-qrcode`) memerlukan origin HTTPS asli dan verifikasi manual pada perangkat HP (iOS Safari & Android Chrome) setelah deployment HTTPS; cadangan input kode aset manual selalu tersedia bagi pegawai terautentikasi.
4. **Ruang Lingkup Integrasi:** Aplikasi tidak terintegrasi langsung dengan sistem *core banking* maupun buku besar akuntansi (*General Ledger*).
