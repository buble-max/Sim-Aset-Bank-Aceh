import { randomBytes } from "node:crypto";
import {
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

  // 1. Units (1-level hierarchy: Kantor Pusat -> 3 Divisi, plus 1 Kantor Cabang)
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

  // 2. Locations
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

  // 4. Dummy Users (development/demo ONLY; production accounts MUST use CLI)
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
      unitId: kpOps.id,
    },
  });

  // 5. Sample Dummy Assets (12 assets across all 4 categories & units)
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
    },
  ];

  const createdAssets: Record<string, string> = {};
  const samplePhotoSpecs: Record<string, { label: string; category: string }> = {
    "BAS-ELK-2024-0002": { label: "Laptop Kerja ThinkPad T14", category: "ELK" },
    "BAS-KND-2024-0001": { label: "Mobil Kas Keliling L300", category: "KND" },
    "BAS-FRN-2023-0001": { label: "Brankas Tahan Api Chubbsafes", category: "PRB" },
  };

  for (const item of sampleAssets) {
    const asset = await prisma.asset.upsert({
      where: { assetCode: item.assetCode },
      update: {},
      create: {
        ...item,
        qrToken: makeQrToken(),
        createdById: adminUser.id,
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

  // 6. Sample pending request & scheduled maintenance & damage report (idempotent)
  const printerAssetId = createdAssets["BAS-ELK-2025-0002"];
  const oldPcAssetId = createdAssets["BAS-ELK-2022-0001"];
  const serverAssetId = createdAssets["BAS-ELK-2024-0001"];

  if (oldPcAssetId) {
    await prisma.assetRequest.upsert({
      where: { requestNumber: "REQ-HPS-2026-0001" },
      update: {},
      create: {
        requestNumber: "REQ-HPS-2026-0001",
        type: RequestType.PENGHAPUSAN,
        assetId: oldPcAssetId,
        status: RequestStatus.MENUNGGU_PERSETUJUAN,
        requestedById: stafUser.id,
        reason: "Motherboard rusak berat dan masa manfaat ekonomis sudah habis (data dummy).",
        reportedCondition: AssetCondition.RUSAK_BERAT,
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

  // 7. Idempotent initial audit log marker — NEVER duplicates on re-run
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
        metadata: { assetCount: sampleAssets.length },
        scopeUnitId: kp.id,
        scopeBranchId: kp.id,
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
