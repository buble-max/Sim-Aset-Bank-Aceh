import { describe, expect, test } from "bun:test";
import {
  extractQrTokenFromScanText,
  PUBLIC_ASSET_SCAN_FIELDS,
  toPublicAssetScanDto,
} from "@/application/scan/scan-whitelist";

describe("Public Scan 5-Field Whitelist & QR Payload Parser", () => {
  test("strips all sensitive and extra fields, returning strictly the 5 whitelisted keys", () => {
    const rawAssetWithSensitiveFields = {
      id: "asset-internal-id",
      qrToken: "secret-32-char-qr-token-12345678",
      assetCode: "BAS-ELK-2024-0001",
      name: "Server Rack Dell PowerEdge R750",
      category: { name: "Elektronik", code: "ELK" },
      condition: "BAIK",
      status: "AKTIF",
      holderName: "Tim Infrastruktur TI (Sensitive)",
      unitId: "unit-ti",
      unit: { code: "KP-TI", name: "Divisi TI" },
      locationId: "loc-srv",
      location: { code: "R-SRV-01", name: "Ruang Data Center" },
      acquisitionCost: 145000000,
      residualValue: 10000000,
      netBookValue: 77500000,
      serialNumber: "SN-999",
      notes: "Internal banking note",
      extraUnexpectedField: "must-never-leak",
    };

    const dto = toPublicAssetScanDto(rawAssetWithSensitiveFields);
    expect(Object.keys(dto).sort()).toEqual([...PUBLIC_ASSET_SCAN_FIELDS].sort());
    expect(dto).toEqual({
      assetCode: "BAS-ELK-2024-0001",
      name: "Server Rack Dell PowerEdge R750",
      categoryName: "Elektronik",
      condition: "BAIK",
      status: "AKTIF",
      hasPhoto: false,
      photoUrl: null,
    });

    const dtoWithPhoto = toPublicAssetScanDto({
      ...rawAssetWithSensitiveFields,
      photoStorageKey: "a".repeat(32) + ".webp",
      photoUpdatedAt: new Date("2026-12-12T00:00:00.000Z"),
    });
    expect(dtoWithPhoto.hasPhoto).toBe(true);
    expect(dtoWithPhoto.photoUrl).toBe(
      `/api/scan/${rawAssetWithSensitiveFields.qrToken}/photo?v=${new Date("2026-12-12T00:00:00.000Z").getTime()}`
    );

    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("Tim Infrastruktur");
    expect(serialized).not.toContain("Ruang Data Center");
    expect(serialized).not.toContain("KP-TI");
    expect(serialized).not.toContain("145000000");
    expect(serialized).not.toContain("must-never-leak");
  });

  test("extracts 32-char QR token from full HTTPS URL, relative path, or raw token", () => {
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    expect(extractQrTokenFromScanText(`https://aset.bankaceh.example/scan/${token}`)).toBe(token);
    expect(extractQrTokenFromScanText(`/scan/${token}?ref=qr`)).toBe(token);
    expect(extractQrTokenFromScanText(token)).toBe(token);
    expect(extractQrTokenFromScanText("https://evil.example/other/path")).toBeNull();
    expect(extractQrTokenFromScanText("BAS-ELK-2024-0001")).toBeNull();
  });
});
