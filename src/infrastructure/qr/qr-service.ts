import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { getEnv } from "@/infrastructure/config/env";

/**
 * 24 random bytes encoded as base64url = 32 URL-safe characters = 192 bits of entropy.
 * Never embeds sequential IDs, asset codes, or internal metadata.
 */
export const QR_TOKEN_REGEX = /^[A-Za-z0-9_-]{32}$/;

export function generateQrToken(): string {
  return randomBytes(24).toString("base64url");
}

export function isValidQrTokenFormat(token: string): boolean {
  return typeof token === "string" && QR_TOKEN_REGEX.test(token);
}

export function buildQrScanUrl(qrToken: string, appUrl?: string): string {
  const base = (appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");
  return `${base}/scan/${qrToken}`;
}

export async function generateQrDataUrl(
  qrToken: string,
  appUrl?: string
): Promise<string> {
  const url = buildQrScanUrl(qrToken, appUrl);
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 240,
    color: {
      dark: "#0F172A",
      light: "#FFFFFF",
    },
  });
}
