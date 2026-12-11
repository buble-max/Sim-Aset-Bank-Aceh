import { describe, expect, test } from "bun:test";
import {
  buildQrScanUrl,
  generateQrDataUrl,
  generateQrToken,
  isValidQrTokenFormat,
} from "@/infrastructure/qr/qr-service";

describe("QR Service (192-bit CSPRNG token & label generation)", () => {
  test("generates unique 32-char base64url tokens (192-bit entropy) with zero collisions", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const token = generateQrToken();
      expect(token).toHaveLength(32);
      expect(isValidQrTokenFormat(token)).toBe(true);
      expect(token.includes("BAS-")).toBe(false);
      expect(seen.has(token)).toBe(false);
      seen.add(token);
    }
    expect(seen.size).toBe(50);
  });

  test("rejects malformed or sequential QR token formats", () => {
    expect(isValidQrTokenFormat("")).toBe(false);
    expect(isValidQrTokenFormat("12345")).toBe(false);
    expect(isValidQrTokenFormat("BAS-ELK-2026-0001")).toBe(false);
    expect(isValidQrTokenFormat("a".repeat(31))).toBe(false);
    expect(isValidQrTokenFormat("a".repeat(33))).toBe(false);
    expect(isValidQrTokenFormat("invalid$chars!@#1234567890123456")).toBe(false);
  });

  test("builds HTTPS scan URL and renders PNG data URL for QR sticker", async () => {
    const token = generateQrToken();
    const url = buildQrScanUrl(token, "https://aset.bankaceh.example");
    expect(url).toBe(`https://aset.bankaceh.example/scan/${token}`);

    const dataUrl = await generateQrDataUrl(token, "https://aset.bankaceh.example");
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });
});
