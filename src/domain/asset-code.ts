export type DomainRequestType = "MUTASI" | "PERBAIKAN" | "PEMELIHARAAN" | "PENGHAPUSAN";

const REQUEST_TYPE_PREFIX: Record<DomainRequestType, string> = {
  MUTASI: "MUT",
  PERBAIKAN: "PRB",
  PEMELIHARAAN: "PML",
  PENGHAPUSAN: "HPS",
};

export function formatAssetCode(
  categoryCode: string,
  year: number,
  sequence: number
): string {
  const cleanCat = categoryCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,6}$/.test(cleanCat)) {
    throw new Error(`Kode kategori aset tidak valid: "${categoryCode}"`);
  }
  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    throw new Error(`Tahun perolehan tidak valid: ${year}`);
  }
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error(`Nomor urut aset harus bilangan bulat >= 1 (diterima: ${sequence})`);
  }
  const padded = String(sequence).padStart(4, "0");
  return `BAS-${cleanCat}-${year}-${padded}`;
}

export function formatRequestNumber(
  type: DomainRequestType,
  year: number,
  sequence: number
): string {
  const prefix = REQUEST_TYPE_PREFIX[type];
  if (!prefix) {
    throw new Error(`Tipe pengajuan tidak valid: "${type}"`);
  }
  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    throw new Error(`Tahun pengajuan tidak valid: ${year}`);
  }
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error(`Nomor urut pengajuan harus bilangan bulat >= 1 (diterima: ${sequence})`);
  }
  const padded = String(sequence).padStart(4, "0");
  return `REQ-${prefix}-${year}-${padded}`;
}
