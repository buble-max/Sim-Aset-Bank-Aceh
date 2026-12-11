import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { QR_TOKEN_REGEX, isValidQrTokenFormat } from "@/application/scan/scan-whitelist";
import { getEnv } from "@/infrastructure/config/env";

export { QR_TOKEN_REGEX, isValidQrTokenFormat };

export function generateQrToken(): string {
  return randomBytes(24).toString("base64url");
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
