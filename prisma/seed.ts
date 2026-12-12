import { randomBytes } from "node:crypto";
import {
  ApprovalFlow,
  AssetCondition,
  AssetStatus,
  DamageReportStatus,
  DamageSeverity,
  MaintenanceStatus,
  MaintenanceType,
  PrismaClient,
  RequestStatus,
  RequestType,
  UnitType,
  UserAccountStatus,
  UserRole,
} from "@prisma/client";
import { hashPassword } from "../src/infrastructure/auth/password";
import { readAssetPhoto, saveAssetPhoto } from "../src/infrastructure/media/photo-storage";
import { generateSyntheticAssetPhotoWebp } from "../src/infrastructure/media/synthetic-photo";

export function assertSeedAllowed(env: Record<string, string | undefined> = process.env): void {
  const isProd = env.NODE_ENV === "production";
  const allowDemo = env.ALLOW_DEMO_SEED === "true";
  if (isProd && !allowDemo) {
    throw new Error(
      "Refusing to run demo seed in production (NODE_ENV=production). " +
        "Set ALLOW_DEMO_SEED=true only if you explicitly intend to seed dummy demo data."
    );
  }
}

function makeQrToken(): string {
  return randomBytes(24).toString("base64url");
}

export interface DemoSeedOptions {
  seedSamplePhotos?: boolean;
}

export async function runDemoSeed(
  prisma: PrismaClient,
  options: DemoSeedOptions = {}
): Promise<void> {
  assertSeedAllowed(process.env);
  const shouldSeedPhotos =
    options.seedSamplePhotos ?? process.env.USE_TEST_DB !== "true";

  // 1. Units (1 Kantor Pusat + 3 Divisi, 2 Kantor Cabang + masing-masing 1 KCP)
  const kp = await prisma.unit.upsert({
    where: { code: "KP" },
    update: { name: "Kantor Pusat PT Bank Aceh Syariah (Dummy)", type: UnitType.KANTOR_PUSAT },
    create: {
      code: "KP",
      name: "Kantor Pusat PT Bank Aceh Syariah (Dummy)",
      type: UnitType.KANTOR_PUSAT,
      address: "Jl. Tgk. H. Mohd. Daud Beureueh No. 24, Banda Aceh",
    },
  });

  const kpUmum = await prisma.unit.upsert({
    where: { code: "KP-UMUM" },
    update: { parentUnitId: kp.id },
    create: {
      code: "KP-UMUM",
      name: "Bagian Umum & Logistik",
      type: UnitType.DIVISI,
      parentUnitId: kp.id,
      address: "Gedung Kantor Pusat Lt. 2",
    },
  });

  const kpTi = await prisma.unit.upsert({
    where: { code: "KP-TI" },
    update: { parentUnitId: kp.id },
    create: {
      code: "KP-TI",
      name: "Divisi Teknologi Informasi",
      type: UnitType.DIVISI,
      parentUnitId: kp.id,
      address: "Gedung Kantor Pusat Lt. 4",
    },
  });

  const kpOps = await prisma.unit.upsert({
    where: { code: "KP-OPS" },
    update: { parentUnitId: kp.id },
    create: {
      code: "KP-OPS",
      name: "Divisi Operasional & Audit",
      type: UnitType.DIVISI,
      parentUnitId: kp.id,
      address: "Gedung Kantor Pusat Lt. 3",
    },
  });

  const kcBna = await prisma.unit.upsert({
    where: { code: "KC-BNA" },
    update: {},
    create: {
      code: "KC-BNA",
      name: "Kantor Cabang Utama Banda Aceh (Dummy)",
      type: UnitType.KANTOR_CABANG,
      address: "Jl. Teuku Nyak Arief No. 10, Banda Aceh",
    },
  });

  const kcpLmn = await prisma.unit.upsert({
    where: { code: "KCP-LMN" },
    update: { parentUnitId: kcBna.id, type: UnitType.KCP },
    create: {
      code: "KCP-LMN",
      name: "KCP Lamnyong (Dummy)",
      type: UnitType.KCP,
      parentUnitId: kcBna.id,
      address: "Jl. T. Nyak Arief Simpang Lamnyong, Banda Aceh",
    },
  });

  const kcLsm = await prisma.unit.upsert({
    where: { code: "KC-LSM" },
    update: {},
    create: {
      code: "KC-LSM",
      name: "Kantor Cabang Lhokseumawe (Dummy)",
      type: UnitType.KANTOR_CABANG,
      address: "Jl. Merdeka No. 18, Lhokseumawe",
    },
  });

  const kcpKru = await prisma.unit.upsert({
    where: { code: "KCP-KRU" },
    update: { parentUnitId: kcLsm.id, type: UnitType.KCP },
    create: {
      code: "KCP-KRU",
      name: "KCP Krueng Geukueh (Dummy)",
      type: UnitType.KCP,
      parentUnitId: kcLsm.id,
      address: "Jl. Medan - Banda Aceh Km 255, Dewantara",
    },
  });

  // 2. Locations across all 8 units
  const locUmum = await prisma.location.upsert({
    where: { unitId_code: { unitId: kpUmum.id, code: "R-LOG-01" } },
    update: {},
    create: { unitId: kpUmum.id, code: "R-LOG-01", name: "Ruang Logistik & Gudang Aset", floor: "Lantai 2" },
  });

  const locParkir = await prisma.location.upsert({
    where: { unitId_code: { unitId: kpUmum.id, code: "PARKIR-KP" } },
    update: {},
    create: { unitId: kpUmum.id, code: "PARKIR-KP", name: "Pool Kendaraan Operasional", floor: "Basement" },
  });

  const locServer = await prisma.location.upsert({
    where: { unitId_code: { unitId: kpTi.id, code: "R-SRV-01" } },
    update: {},
    create: { unitId: kpTi.id, code: "R-SRV-01", name: "Ruang Data Center & Server", floor: "Lantai 4" },
  });

  const locTiWork = await prisma.location.upsert({
    where: { unitId_code: { unitId: kpTi.id, code: "R-TI-02" } },
    update: {},
    create: { unitId: kpTi.id, code: "R-TI-02", name: "Ruang Kerja Engineering TI", floor: "Lantai 4" },
  });

  const locOps = await prisma.location.upsert({
    where: { unitId_code: { unitId: kpOps.id, code: "R-OPS-01" } },
    update: {},
    create: { unitId: kpOps.id, code: "R-OPS-01", name: "Ruang Audit & Operasional Pusat", floor: "Lantai 3" },
  });

  const locTeller = await prisma.location.upsert({
    where: { unitId_code: { unitId: kcBna.id, code: "KC-TLR-01" } },
    update: {},
    create: { unitId: kcBna.id, code: "KC-TLR-01", name: "Area Teller & Layanan Nasabah", floor: "Lantai 1" },
  });

  const locKcPimp = await prisma.location.upsert({
    where: { unitId_code: { unitId: kcBna.id, code: "KC-RPT-01" } },
    update: {},
    create: { unitId: kcBna.id, code: "KC-RPT-01", name: "Ruang Rapat & Back Office Cabang", floor: "Lantai 2" },
  });

  const locLmn = await prisma.location.upsert({
    where: { unitId_code: { unitId: kcpLmn.id, code: "LMN-01" } },
    update: {},
    create: { unitId: kcpLmn.id, code: "LMN-01", name: "Area Layanan & Teller KCP Lamnyong", floor: "Lantai 1" },
  });

  const locLsmTeller = await prisma.location.upsert({
    where: { unitId_code: { unitId: kcLsm.id, code: "LSM-TLR-01" } },
    update: {},
    create: { unitId: kcLsm.id, code: "LSM-TLR-01", name: "Area Teller & Layanan KC Lhokseumawe", floor: "Lantai 1" },
  });

  const locLsmBo = await prisma.location.upsert({
    where: { unitId_code: { unitId: kcLsm.id, code: "LSM-BO-01" } },
    update: {},
    create: { unitId: kcLsm.id, code: "LSM-BO-01", name: "Ruang Back Office & Pimpinan KC Lhokseumawe", floor: "Lantai 2" },
  });

  const locKru = await prisma.location.upsert({
    where: { unitId_code: { unitId: kcpKru.id, code: "KRU-01" } },
    update: {},
    create: { unitId: kcpKru.id, code: "KRU-01", name: "Area Layanan & Teller KCP Krueng Geukueh", floor: "Lantai 1" },
  });

  // 3. Asset Categories (straight-line default useful life)
  const catElk = await prisma.assetCategory.upsert({
    where: { code: "ELK" },
    update: {},
    create: {
      code: "ELK",
      name: "Elektronik",
      defaultUsefulLifeYears: 4,
      description: "Perangkat komputer, laptop, server, printer, dan peralatan TI",
    },
  });

  const catKnd = await prisma.assetCategory.upsert({
    where: { code: "KND" },
    update: {},
    create: {
      code: "KND",
      name: "Kendaraan",
      defaultUsefulLifeYears: 8,
      description: "Kendaraan dinas dan operasional bank",
    },
  });

  const catFrn = await prisma.assetCategory.upsert({
    where: { code: "FRN" },
    update: {},
    create: {
      code: "FRN",
      name: "Furnitur",
      defaultUsefulLifeYears: 5,
      description: "Meja kerja, kursi ergonomis, lemari arsip, dan brankas",
    },
  });

  const catGdg = await prisma.assetCategory.upsert({
    where: { code: "GDG" },
    update: {},
    create: {
      code: "GDG",
      name: "Gedung",
      defaultUsefulLifeYears: 20,
      description: "Bangunan kantor, ruang layanan, dan fasilitas gedung",
    },
  });

  // 4. Dummy Users covering ALL 10 roles (AKTIF in demo seed; production MUST use CLI)
  const demoPasswordHash = await hashPassword("DemoBank2026!");

  const adminUser = await prisma.user.upsert({
    where: { email: "admin@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-ADM-001",
      name: "Ahmad Fauzan (Admin Aset - Dummy)",
      email: "admin@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.ADMIN_ASET,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kpUmum.id,
    },
  });

  const stafUser = await prisma.user.upsert({
    where: { email: "staf@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-STF-001",
      name: "Cut Nadia Putri (Staf Cabang - Dummy)",
      email: "staf@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.STAF_UNIT,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcBna.id,
    },
  });

  const kabagUser = await prisma.user.upsert({
    where: { email: "kabag@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KBG-001",
      name: "Teuku Hendra Wijaya (Kepala Bagian - Dummy)",
      email: "kabag@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KEPALA_BAGIAN,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kpUmum.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "auditor@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-AUD-001",
      name: "Siti Rahmah (Auditor Internal - Dummy)",
      email: "auditor@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.AUDITOR,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kpOps.id,
    },
  });

  // HQ Kasie accounts
  await prisma.user.upsert({
    where: { email: "kasie.umum.kp@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KSU-KP",
      name: "Bustamam Arif (Kasie Umum Pusat - Dummy)",
      email: "kasie.umum.kp@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KASIE_UMUM,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kpUmum.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kasie.ops.kp@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KSO-KP",
      name: "Miftahul Jannah (Kasie Ops Pusat - Dummy)",
      email: "kasie.ops.kp@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KASIE_OPERASIONAL,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kpUmum.id,
    },
  });

  // KC-BNA & KCP-LMN accounts (6 new roles active)
  const adminBna = await prisma.user.upsert({
    where: { email: "admin.bna@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-ACB-001",
      name: "M. Iqbal Pratama (Admin Cabang BNA - Dummy)",
      email: "admin.bna@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.ADMIN_CABANG,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcBna.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kacab.bna@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KCB-001",
      name: "Irwansyah Putra (Kepala Cabang BNA - Dummy)",
      email: "kacab.bna@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KEPALA_CABANG,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcBna.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kasie.umum.bna@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KSU-BNA",
      name: "Zulfikar Hasan (Kasie Umum BNA - Dummy)",
      email: "kasie.umum.bna@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KASIE_UMUM,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcBna.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kasie.ops.bna@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KSO-BNA",
      name: "Nurul Hidayah (Kasie Ops BNA - Dummy)",
      email: "kasie.ops.bna@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KASIE_OPERASIONAL,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcBna.id,
    },
  });

  const kakcpLmn = await prisma.user.upsert({
    where: { email: "kakcp.lmn@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KKP-LMN",
      name: "Faisal Ramadhan (Kepala KCP Lamnyong - Dummy)",
      email: "kakcp.lmn@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KEPALA_KCP,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcpLmn.id,
    },
  });

  const stafLmn = await prisma.user.upsert({
    where: { email: "staf.lmn@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-SKP-LMN",
      name: "Rina Maulida (Staf KCP Lamnyong - Dummy)",
      email: "staf.lmn@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.STAF_KCP,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcpLmn.id,
    },
  });

  // KC-LSM & KCP-KRU accounts (Branch 2 + KCP 2 for cross-branch isolation)
  const adminLsm = await prisma.user.upsert({
    where: { email: "admin.lsm@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-ACB-002",
      name: "Reza Mahendra (Admin Cabang LSM - Dummy)",
      email: "admin.lsm@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.ADMIN_CABANG,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcLsm.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kacab.lsm@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KCB-002",
      name: "Tgk. Syahrul Anwar (Kepala Cabang LSM - Dummy)",
      email: "kacab.lsm@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KEPALA_CABANG,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcLsm.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kasie.umum.lsm@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KSU-LSM",
      name: "Hendra Saputra (Kasie Umum LSM - Dummy)",
      email: "kasie.umum.lsm@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KASIE_UMUM,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcLsm.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kasie.ops.lsm@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KSO-LSM",
      name: "Yuni Kartika (Kasie Ops LSM - Dummy)",
      email: "kasie.ops.lsm@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KASIE_OPERASIONAL,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcLsm.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "kakcp.kru@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-KKP-KRU",
      name: "Darwis Munandar (Kepala KCP Krueng Geukueh - Dummy)",
      email: "kakcp.kru@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.KEPALA_KCP,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcpKru.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "staf.kru@demo.bankaceh.local" },
    update: {},
    create: {
      nip: "DEMO-SKP-KRU",
      name: "Nadia Safira (Staf KCP Krueng Geukueh - Dummy)",
      email: "staf.kru@demo.bankaceh.local",
      passwordHash: demoPasswordHash,
      role: UserRole.STAF_KCP,
      accountStatus: UserAccountStatus.AKTIF,
      isActive: true,
      unitId: kcpKru.id,
    },
  });

  // 5. Sample Dummy Assets (26 assets across KP, KC-BNA, KCP-LMN, KC-LSM, KCP-KRU -> spans multiple pages)
  // Note: BAS-ELK-2026-0001 remains the ONLY ELK-2026 asset so auto-increment tests stay deterministic.
  const sampleAssets = [
    {
      assetCode: "BAS-ELK-2024-0001",
      name: "Server Rack Dell PowerEdge R750",
      categoryId: catElk.id,
      brand: "Dell",
      model: "PowerEdge R750",
      specifications: "Dual Intel Xeon Silver, 128GB RAM, 4x 1.92TB NVMe RAID-10",
      serialNumber: "DM-SRV-2024-01",
      acquisitionDate: new Date("2024-01-15"),
      acquisitionCost: "145000000.00",
      usefulLifeYears: 4,
      residualValue: "10000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpTi.id,
      locationId: locServer.id,
      holderName: "Tim Infrastruktur TI (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-ELK-2024-0002",
      name: "Laptop Kerja ThinkPad T14 Gen 4",
      categoryId: catElk.id,
      brand: "Lenovo",
      model: "ThinkPad T14 Gen 4",
      specifications: "Intel Core i7-1355U, 16GB RAM, 512GB SSD",
      serialNumber: "DM-LPT-2024-02",
      acquisitionDate: new Date("2024-03-10"),
      acquisitionCost: "21500000.00",
      usefulLifeYears: 4,
      residualValue: "1500000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpTi.id,
      locationId: locTiWork.id,
      holderName: "Rizal Fahmi (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-ELK-2025-0001",
      name: "Mesin Hitung Uang Glory GNH-710",
      categoryId: catElk.id,
      brand: "Glory",
      model: "GNH-710",
      specifications: "Kecepatan 1.000-2.400 lembar/menit, deteksi UV/MG",
      serialNumber: "DM-MHU-2025-01",
      acquisitionDate: new Date("2025-02-05"),
      acquisitionCost: "32000000.00",
      usefulLifeYears: 4,
      residualValue: "2000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locTeller.id,
      holderName: "Unit Teller Cabang Banda Aceh (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-ELK-2025-0002",
      name: "Printer Passbook Olivetti PR2 Plus",
      categoryId: catElk.id,
      brand: "Olivetti",
      model: "PR2 Plus",
      specifications: "Dot matrix 24-pin, khusus cetak buku tabungan syariah",
      serialNumber: "DM-PRN-2025-02",
      acquisitionDate: new Date("2025-04-20"),
      acquisitionCost: "11800000.00",
      usefulLifeYears: 4,
      residualValue: "500000.00",
      condition: AssetCondition.RUSAK_RINGAN,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locTeller.id,
      holderName: "Cut Nadia Putri (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-ELK-2026-0001",
      name: "UPS APC Smart-UPS 10kVA Online",
      categoryId: catElk.id,
      brand: "APC",
      model: "SRT10KXLI",
      specifications: "Double conversion online 10kVA, rack/tower",
      serialNumber: "DM-UPS-2026-01",
      acquisitionDate: new Date("2026-01-12"),
      acquisitionCost: "68000000.00",
      usefulLifeYears: 4,
      residualValue: "4000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpTi.id,
      locationId: locServer.id,
      holderName: "Tim Infrastruktur TI (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-KND-2023-0001",
      name: "Mobil Operasional Toyota Innova Zenix",
      categoryId: catKnd.id,
      brand: "Toyota",
      model: "Kijang Innova Zenix G",
      specifications: "2.0L Bensin CVT, Putih Mutiara, 7 Penumpang",
      serialNumber: "BL-9001-DM",
      acquisitionDate: new Date("2023-06-01"),
      acquisitionCost: "425000000.00",
      usefulLifeYears: 8,
      residualValue: "65000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpUmum.id,
      locationId: locParkir.id,
      holderName: "Bagian Umum Kantor Pusat (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-KND-2024-0001",
      name: "Mobil Kas Keliling Mitsubishi L300 Box",
      categoryId: catKnd.id,
      brand: "Mitsubishi",
      model: "Colt L300 Modifikasi Kas",
      specifications: "Diesel Euro 4, kompartemen brankas & GPS tracker",
      serialNumber: "BL-9002-DM",
      acquisitionDate: new Date("2024-05-18"),
      acquisitionCost: "310000000.00",
      usefulLifeYears: 8,
      residualValue: "40000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locTeller.id,
      holderName: "Tim Kas Keliling Banda Aceh (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-FRN-2023-0001",
      name: "Brankas Tahan Api Chubbsafes Cobra",
      categoryId: catFrn.id,
      brand: "Chubbsafes",
      model: "Cobra Executive Size 5",
      specifications: "Kunci kombinasi mekanik + kunci ganda, tahan api 60 menit",
      serialNumber: "DM-BRK-2023-01",
      acquisitionDate: new Date("2023-08-10"),
      acquisitionCost: "48000000.00",
      usefulLifeYears: 5,
      residualValue: "5000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locTeller.id,
      holderName: "Supervisor Kas Cabang (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-FRN-2024-0001",
      name: "Set Meja Rapat Eksekutif 12 Kursi",
      categoryId: catFrn.id,
      brand: "Informa Commercial",
      model: "Executive Oak 360",
      specifications: "Meja 360x120cm finishing veneer walnut + 12 kursi kulit sintetis",
      serialNumber: "DM-FRN-2024-01",
      acquisitionDate: new Date("2024-09-01"),
      acquisitionCost: "36000000.00",
      usefulLifeYears: 5,
      residualValue: "0.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locKcPimp.id,
      holderName: "Sekretariat Cabang Banda Aceh (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-FRN-2025-0001",
      name: "Lemari Arsip Besi Sliding 4 Pintu",
      categoryId: catFrn.id,
      brand: "Brother",
      model: "B-304 Sliding",
      specifications: "Plat baja 0.7mm powder coating abu-abu, kunci sentral",
      serialNumber: "DM-FRN-2025-01",
      acquisitionDate: new Date("2025-01-25"),
      acquisitionCost: "9500000.00",
      usefulLifeYears: 5,
      residualValue: "0.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpUmum.id,
      locationId: locUmum.id,
      holderName: "Arsip Bagian Umum (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-GDG-2021-0001",
      name: "Renovasi Permanen Gedung Cabang Banda Aceh",
      categoryId: catGdg.id,
      brand: "Konstruksi Sipil",
      model: "Struktur 2 Lantai Layanan Syariah",
      specifications: "Luas bangunan 650 m2, ruang banking hall & ruang rapat",
      serialNumber: "DM-GDG-2021-01",
      acquisitionDate: new Date("2021-07-01"),
      acquisitionCost: "2400000000.00",
      usefulLifeYears: 20,
      residualValue: "200000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locKcPimp.id,
      holderName: "Manajemen Cabang Banda Aceh (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-ELK-2022-0001",
      name: "PC Desktop Teller Generasi Lama (Demo Rusak Berat)",
      categoryId: catElk.id,
      brand: "HP",
      model: "ProDesk 400 G6",
      specifications: "Intel Core i3, 8GB RAM, 256GB SSD (motherboard rusak)",
      serialNumber: "DM-PC-2022-01",
      acquisitionDate: new Date("2022-02-14"),
      acquisitionCost: "9200000.00",
      usefulLifeYears: 4,
      residualValue: "0.00",
      condition: AssetCondition.RUSAK_BERAT,
      status: AssetStatus.AKTIF,
      unitId: kcBna.id,
      locationId: locTeller.id,
      holderName: "Unit Teller Cabang Banda Aceh (Dummy)",
      createdById: adminUser.id,
    },
    // --- Additional V2 assets: KCP-LMN (4 assets) ---
    {
      assetCode: "BAS-ELK-2025-0003",
      name: "Mesin ATM Diebold Nixdorf CS2060",
      categoryId: catElk.id,
      brand: "Diebold Nixdorf",
      model: "CS2060 Lobby",
      specifications: "4 kaset uang, kamera pin-shield, UPS internal",
      serialNumber: "DM-ATM-LMN-01",
      acquisitionDate: new Date("2025-03-14"),
      acquisitionCost: "165000000.00",
      usefulLifeYears: 4,
      residualValue: "15000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcpLmn.id,
      locationId: locLmn.id,
      holderName: "Layanan KCP Lamnyong (Dummy)",
      createdById: adminBna.id,
    },
    {
      assetCode: "BAS-ELK-2025-0004",
      name: "AC Standing Floor Daikin 3 PK",
      categoryId: catElk.id,
      brand: "Daikin",
      model: "FVRN71AXV14",
      specifications: "Inverter 3 PK untuk area banking hall KCP",
      serialNumber: "DM-AC-LMN-02",
      acquisitionDate: new Date("2025-05-10"),
      acquisitionCost: "24500000.00",
      usefulLifeYears: 4,
      residualValue: "1500000.00",
      condition: AssetCondition.RUSAK_RINGAN,
      status: AssetStatus.AKTIF,
      unitId: kcpLmn.id,
      locationId: locLmn.id,
      holderName: "Rina Maulida (Dummy)",
      createdById: adminBna.id,
    },
    {
      assetCode: "BAS-ELK-2024-0003",
      name: "PC Workstation CS Dell OptiPlex 7010",
      categoryId: catElk.id,
      brand: "Dell",
      model: "OptiPlex 7010 SFF",
      specifications: "Intel Core i5-13500, 16GB RAM, 512GB NVMe, Monitor 24 inci",
      serialNumber: "DM-PC-LMN-03",
      acquisitionDate: new Date("2024-06-18"),
      acquisitionCost: "14800000.00",
      usefulLifeYears: 4,
      residualValue: "1000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcpLmn.id,
      locationId: locLmn.id,
      holderName: "Customer Service KCP Lamnyong (Dummy)",
      createdById: adminBna.id,
    },
    {
      assetCode: "BAS-FRN-2024-0002",
      name: "Meja Counter Teller Syariah 2 Loket",
      categoryId: catFrn.id,
      brand: "Custom Interior Bank",
      model: "Counter Syariah 2-Bay",
      specifications: "HPL motif kayu + kaca pembatas tempered 10mm",
      serialNumber: "DM-FRN-LMN-01",
      acquisitionDate: new Date("2024-02-20"),
      acquisitionCost: "28500000.00",
      usefulLifeYears: 5,
      residualValue: "0.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcpLmn.id,
      locationId: locLmn.id,
      holderName: "KCP Lamnyong (Dummy)",
      createdById: adminBna.id,
    },
    // --- Additional V2 assets: KC-LSM (5 assets) ---
    {
      assetCode: "BAS-ELK-2025-0005",
      name: "Server Cabang HPE ProLiant ML350 Gen11",
      categoryId: catElk.id,
      brand: "HPE",
      model: "ProLiant ML350 Gen11",
      specifications: "Intel Xeon Silver 4410Y, 64GB RAM, 4x 1.2TB SAS RAID-5",
      serialNumber: "DM-SRV-LSM-01",
      acquisitionDate: new Date("2025-01-20"),
      acquisitionCost: "98000000.00",
      usefulLifeYears: 4,
      residualValue: "8000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcLsm.id,
      locationId: locLsmBo.id,
      holderName: "TI Cabang Lhokseumawe (Dummy)",
      createdById: adminLsm.id,
    },
    {
      assetCode: "BAS-ELK-2025-0006",
      name: "Mesin Hitung Uang Laurel J-797",
      categoryId: catElk.id,
      brand: "Laurel",
      model: "J-797 Heavy Duty",
      specifications: "Deteksi uang palsu UV/IR/MG, hopper 500 lembar",
      serialNumber: "DM-MHU-LSM-02",
      acquisitionDate: new Date("2025-03-08"),
      acquisitionCost: "29500000.00",
      usefulLifeYears: 4,
      residualValue: "2000000.00",
      condition: AssetCondition.RUSAK_RINGAN,
      status: AssetStatus.AKTIF,
      unitId: kcLsm.id,
      locationId: locLsmTeller.id,
      holderName: "Unit Teller KC Lhokseumawe (Dummy)",
      createdById: adminLsm.id,
    },
    {
      assetCode: "BAS-KND-2025-0001",
      name: "Mobil Operasional Toyota Avanza Veloz",
      categoryId: catKnd.id,
      brand: "Toyota",
      model: "Veloz 1.5 Q CVT",
      specifications: "1.5L Bensin CVT, Silver Metallic, layanan pemasaran cabang",
      serialNumber: "BL-9105-DM",
      acquisitionDate: new Date("2025-02-12"),
      acquisitionCost: "325000000.00",
      usefulLifeYears: 8,
      residualValue: "50000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcLsm.id,
      locationId: locLsmBo.id,
      holderName: "Bagian Umum KC Lhokseumawe (Dummy)",
      createdById: adminLsm.id,
    },
    {
      assetCode: "BAS-FRN-2025-0002",
      name: "Brankas Utama Ichiban HSC-804",
      categoryId: catFrn.id,
      brand: "Ichiban",
      model: "HSC-804 Fireproof",
      specifications: "Tahan api 2 jam, berat 480 kg, kunci kombinasi ganda",
      serialNumber: "DM-BRK-LSM-01",
      acquisitionDate: new Date("2025-01-10"),
      acquisitionCost: "52000000.00",
      usefulLifeYears: 5,
      residualValue: "5000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcLsm.id,
      locationId: locLsmTeller.id,
      holderName: "Supervisor Kas KC Lhokseumawe (Dummy)",
      createdById: adminLsm.id,
    },
    {
      assetCode: "BAS-GDG-2022-0001",
      name: "Gedung Layanan KC Lhokseumawe (Renovasi)",
      categoryId: catGdg.id,
      brand: "Konstruksi Sipil",
      model: "Gedung 3 Lantai",
      specifications: "Luas bangunan 540 m2, area banking hall & ruang kas",
      serialNumber: "DM-GDG-LSM-01",
      acquisitionDate: new Date("2022-05-01"),
      acquisitionCost: "1850000000.00",
      usefulLifeYears: 20,
      residualValue: "150000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcLsm.id,
      locationId: locLsmBo.id,
      holderName: "Manajemen KC Lhokseumawe (Dummy)",
      createdById: adminLsm.id,
    },
    // --- Additional V2 assets: KCP-KRU (3 assets) ---
    {
      assetCode: "BAS-ELK-2025-0007",
      name: "Mesin Antrean Digital KCP Krueng Geukueh",
      categoryId: catElk.id,
      brand: "Q-Matic",
      model: "Touch Kiosk 21",
      specifications: "Layar sentuh 21 inci, printer thermal 80mm, display LED",
      serialNumber: "DM-ANT-KRU-01",
      acquisitionDate: new Date("2025-04-02"),
      acquisitionCost: "22000000.00",
      usefulLifeYears: 4,
      residualValue: "1000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcpKru.id,
      locationId: locKru.id,
      holderName: "Nadia Safira (Dummy)",
      createdById: adminLsm.id,
    },
    {
      assetCode: "BAS-ELK-2024-0004",
      name: "Printer Passbook Epson PLQ-35",
      categoryId: catElk.id,
      brand: "Epson",
      model: "PLQ-35 Dot Matrix",
      specifications: "24-pin passbook printer khusus buku tabungan & bilyet",
      serialNumber: "DM-PRN-KRU-02",
      acquisitionDate: new Date("2024-08-14"),
      acquisitionCost: "12500000.00",
      usefulLifeYears: 4,
      residualValue: "500000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcpKru.id,
      locationId: locKru.id,
      holderName: "Teller KCP Krueng Geukueh (Dummy)",
      createdById: adminLsm.id,
    },
    {
      assetCode: "BAS-FRN-2024-0003",
      name: "Set Kursi Tunggu Nasabah Stainless 4 Dudukan",
      categoryId: catFrn.id,
      brand: "Chitose",
      model: "Public Bench 4S",
      specifications: "Rangka baja chrome, 2 unit set tunggu ruang nasabah",
      serialNumber: "DM-FRN-KRU-01",
      acquisitionDate: new Date("2024-07-05"),
      acquisitionCost: "14000000.00",
      usefulLifeYears: 5,
      residualValue: "0.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kcpKru.id,
      locationId: locKru.id,
      holderName: "KCP Krueng Geukueh (Dummy)",
      createdById: adminLsm.id,
    },
    // --- Additional HQ assets (2 assets) ---
    {
      assetCode: "BAS-ELK-2024-0005",
      name: "Scanner Dokumen High-Speed Fujitsu fi-8170",
      categoryId: catElk.id,
      brand: "Fujitsu",
      model: "fi-8170 Duplex",
      specifications: "70 ppm duplex ADF 100 lembar untuk digitalisasi arsip audit",
      serialNumber: "DM-SCN-OPS-01",
      acquisitionDate: new Date("2024-11-11"),
      acquisitionCost: "18900000.00",
      usefulLifeYears: 4,
      residualValue: "1000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpOps.id,
      locationId: locOps.id,
      holderName: "Tim Audit Internal Pusat (Dummy)",
      createdById: adminUser.id,
    },
    {
      assetCode: "BAS-FRN-2026-0001",
      name: "Rak Mobile File Arsip 6 Lemari",
      categoryId: catFrn.id,
      brand: "Alba",
      model: "MF-6-22 Mechanical",
      specifications: "Sistem rel mekanik kapasitas arsip dokumen kredit & umum",
      serialNumber: "DM-FRN-KP-02",
      acquisitionDate: new Date("2026-01-18"),
      acquisitionCost: "44000000.00",
      usefulLifeYears: 5,
      residualValue: "2000000.00",
      condition: AssetCondition.BAIK,
      status: AssetStatus.AKTIF,
      unitId: kpUmum.id,
      locationId: locUmum.id,
      holderName: "Arsip Bagian Umum Pusat (Dummy)",
      createdById: adminUser.id,
    },
  ];

  const createdAssets: Record<string, string> = {};
  const samplePhotoSpecs: Record<string, { label: string; category: string }> = {
    "BAS-ELK-2024-0002": { label: "Laptop Kerja ThinkPad T14", category: "ELK" },
    "BAS-ELK-2025-0001": { label: "Mesin Hitung Uang Glory", category: "MKR" },
    "BAS-KND-2024-0001": { label: "Mobil Kas Keliling L300", category: "KND" },
    "BAS-FRN-2023-0001": { label: "Brankas Tahan Api Chubbsafes", category: "PRB" },
    "BAS-ELK-2025-0003": { label: "Mesin ATM KCP Lamnyong", category: "MKR" },
    "BAS-ELK-2025-0005": { label: "Server Cabang KC Lhokseumawe", category: "ELK" },
    "BAS-KND-2025-0001": { label: "Mobil Operasional KC LSM", category: "KND" },
    "BAS-ELK-2025-0007": { label: "Mesin Antrean KCP Krueng", category: "ELK" },
  };

  for (const item of sampleAssets) {
    const asset = await prisma.asset.upsert({
      where: { assetCode: item.assetCode },
      update: {},
      create: {
        ...item,
        qrToken: makeQrToken(),
        notes: "Data contoh (dummy) untuk demonstrasi dan pengujian sistem.",
      },
    });
    createdAssets[item.assetCode] = asset.id;

    const photoSpec = samplePhotoSpecs[item.assetCode];
    if (shouldSeedPhotos && photoSpec) {
      const existingPhoto = asset.photoStorageKey
        ? await readAssetPhoto(asset.photoStorageKey)
        : null;
      if (!existingPhoto) {
        const webp = await generateSyntheticAssetPhotoWebp({
          code: item.assetCode,
          label: photoSpec.label,
          category: photoSpec.category,
        });
        const storageKey = await saveAssetPhoto(webp);
        await prisma.asset.update({
          where: { id: asset.id },
          data: {
            photoStorageKey: storageKey,
            photoMimeType: "image/webp",
            photoUpdatedAt: new Date(),
          },
        });
      }
    }
  }

  // 6. Sample pending requests, scheduled maintenance & damage reports (idempotent)
  const printerAssetId = createdAssets["BAS-ELK-2025-0002"];
  const oldPcAssetId = createdAssets["BAS-ELK-2022-0001"];
  const serverAssetId = createdAssets["BAS-ELK-2024-0001"];
  const kcpAcAssetId = createdAssets["BAS-ELK-2025-0004"];
  const lsmMhuAssetId = createdAssets["BAS-ELK-2025-0006"];
  const lsmServerAssetId = createdAssets["BAS-ELK-2025-0005"];

  if (oldPcAssetId) {
    await prisma.assetRequest.upsert({
      where: { requestNumber: "REQ-HPS-2026-0001" },
      update: {},
      create: {
        requestNumber: "REQ-HPS-2026-0001",
        type: RequestType.PENGHAPUSAN,
        approvalFlow: ApprovalFlow.SINGLE_STAGE,
        assetId: oldPcAssetId,
        status: RequestStatus.MENUNGGU_PERSETUJUAN,
        requestedById: stafUser.id,
        reason: "Motherboard rusak berat dan masa manfaat ekonomis sudah habis (data dummy).",
        reportedCondition: AssetCondition.RUSAK_BERAT,
      },
    });
  }

  // Sample 2-stage KCP request waiting at Stage 2 (KASIE_UMUM KC-BNA)
  if (kcpAcAssetId) {
    await prisma.assetRequest.upsert({
      where: { requestNumber: "REQ-PML-2026-0001" },
      update: {},
      create: {
        requestNumber: "REQ-PML-2026-0001",
        type: RequestType.PEMELIHARAAN,
        approvalFlow: ApprovalFlow.TWO_STAGE_KCP,
        assetId: kcpAcAssetId,
        status: RequestStatus.MENUNGGU_PERSETUJUAN_TAHAP_2,
        requestedById: stafLmn.id,
        reason: "Servis berkala & isi ulang freon AC area layanan KCP Lamnyong (data dummy).",
        stage1ReviewedById: kakcpLmn.id,
        stage1ReviewedAt: new Date("2026-12-11T09:30:00.000Z"),
        stage1ReviewNotes: "Disetujui tahap 1 KCP; mohon persetujuan Kasie Umum Cabang.",
      },
    });
  }

  // Sample KC-LSM request for Branch 2
  if (lsmMhuAssetId) {
    await prisma.assetRequest.upsert({
      where: { requestNumber: "REQ-PRB-2026-0001" },
      update: {},
      create: {
        requestNumber: "REQ-PRB-2026-0001",
        type: RequestType.PERBAIKAN,
        approvalFlow: ApprovalFlow.SINGLE_STAGE,
        assetId: lsmMhuAssetId,
        status: RequestStatus.MENUNGGU_PERSETUJUAN,
        requestedById: adminLsm.id,
        reason: "Kalibrasi sensor UV/MG mesin hitung uang teller KC Lhokseumawe (data dummy).",
        reportedCondition: AssetCondition.RUSAK_RINGAN,
      },
    });
  }

  const existingScheduled = await prisma.maintenanceRecord.findFirst({
    where: { assetId: serverAssetId, type: MaintenanceType.TERJADWAL },
  });
  if (!existingScheduled && serverAssetId) {
    await prisma.maintenanceRecord.create({
      data: {
        assetId: serverAssetId,
        type: MaintenanceType.TERJADWAL,
        status: MaintenanceStatus.DIJADWALKAN,
        scheduledDate: new Date("2026-12-28"),
        vendorName: "PT Mitra Data Center (Dummy)",
        description: "Pemeliharaan preventif kuartalan: pembersihan rak server & cek RAID",
        cost: "2500000.00",
        handledById: adminUser.id,
      },
    });
  }

  const existingLsmScheduled = await prisma.maintenanceRecord.findFirst({
    where: { assetId: lsmServerAssetId, type: MaintenanceType.TERJADWAL },
  });
  if (!existingLsmScheduled && lsmServerAssetId) {
    await prisma.maintenanceRecord.create({
      data: {
        assetId: lsmServerAssetId,
        type: MaintenanceType.TERJADWAL,
        status: MaintenanceStatus.DIJADWALKAN,
        scheduledDate: new Date("2026-12-29"),
        vendorName: "PT Solusi Infrastruktur Aceh (Dummy)",
        description: "Pembersihan rutin server cabang & pengecekan baterai UPS KC Lhokseumawe",
        cost: "1750000.00",
        handledById: adminLsm.id,
      },
    });
  }

  const existingDamage = await prisma.damageReport.findFirst({
    where: { assetId: printerAssetId },
  });
  if (!existingDamage && printerAssetId) {
    await prisma.damageReport.create({
      data: {
        assetId: printerAssetId,
        reportedById: stafUser.id,
        severity: DamageSeverity.RUSAK_RINGAN,
        description: "Ribbon printer sering macet saat cetak halaman akhir buku tabungan (dummy).",
        status: DamageReportStatus.DILAPORKAN,
      },
    });
  }

  // 7. Idempotent initial audit log markers (HQ + per-branch scope) — NEVER duplicates on re-run
  const existingSeedAudit = await prisma.auditLog.findFirst({
    where: { entityType: "SEED", entityId: "INITIAL_DEMO_SEED" },
  });
  if (!existingSeedAudit) {
    await prisma.auditLog.create({
      data: {
        actorId: kabagUser.id,
        actorLabel: "SYSTEM_SEED",
        action: "DEMO_SEED_INITIALIZED",
        entityType: "SEED",
        entityId: "INITIAL_DEMO_SEED",
        summary: "Inisialisasi data contoh (dummy) SIM Aset PT Bank Aceh Syariah",
        notes: "Bukan data asli bank — khusus pengembangan dan pengujian.",
        metadata: { assetCount: sampleAssets.length, unitCount: 8 },
        scopeUnitId: kp.id,
        scopeBranchId: kp.id,
      },
    });
  }

  const existingBnaAudit = await prisma.auditLog.findFirst({
    where: { entityType: "SEED", entityId: "SEED_BRANCH_KC_BNA" },
  });
  if (!existingBnaAudit) {
    await prisma.auditLog.create({
      data: {
        actorId: adminBna.id,
        actorLabel: `${adminBna.name} (${adminBna.nip})`,
        action: "BRANCH_SEED_INITIALIZED",
        entityType: "SEED",
        entityId: "SEED_BRANCH_KC_BNA",
        summary: "Inisialisasi data inventaris dummy Cabang Banda Aceh & KCP Lamnyong",
        metadata: { branchCode: "KC-BNA", kcpCode: "KCP-LMN" },
        scopeUnitId: kcBna.id,
        scopeBranchId: kcBna.id,
      },
    });
  }

  const existingLsmAudit = await prisma.auditLog.findFirst({
    where: { entityType: "SEED", entityId: "SEED_BRANCH_KC_LSM" },
  });
  if (!existingLsmAudit) {
    await prisma.auditLog.create({
      data: {
        actorId: adminLsm.id,
        actorLabel: `${adminLsm.name} (${adminLsm.nip})`,
        action: "BRANCH_SEED_INITIALIZED",
        entityType: "SEED",
        entityId: "SEED_BRANCH_KC_LSM",
        summary: "Inisialisasi data inventaris dummy Cabang Lhokseumawe & KCP Krueng Geukueh",
        metadata: { branchCode: "KC-LSM", kcpCode: "KCP-KRU" },
        scopeUnitId: kcLsm.id,
        scopeBranchId: kcLsm.id,
      },
    });
  }
}

if (import.meta.main) {
  const prisma = new PrismaClient();
  runDemoSeed(prisma)
    .then(() => {
      console.log("[OK] Demo dummy seed selesai.");
    })
    .catch((err) => {
      console.error("[ERROR]", err instanceof Error ? err.message : err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
