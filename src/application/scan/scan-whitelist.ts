/**
 * 24 random bytes encoded as base64url = 32 URL-safe characters = 192 bits of entropy.
 * Pure format guard safe for both server and client bundles (no Node.js imports).
 */
export const QR_TOKEN_REGEX = /^[A-Za-z0-9_-]{32}$/;

export function isValidQrTokenFormat(token: string): boolean {
  return typeof token === "string" && QR_TOKEN_REGEX.test(token);
}

export const PUBLIC_ASSET_SCAN_FIELDS = [
  "assetCode",
  "name",
  "categoryName",
  "condition",
  "status",
  "hasPhoto",
  "photoUrl",
] as const;

export interface PublicAssetScanDto {
  assetCode: string;
  name: string;
  categoryName: string;
  condition: string;
  status: string;
  hasPhoto: boolean;
  photoUrl: string | null;
}

interface RawPublicAssetInput {
  qrToken?: string | null;
  assetCode: string;
  name: string;
  condition: string;
  status: string;
  category: { name: string };
  photoStorageKey?: string | null;
  photoUpdatedAt?: Date | null;
}

/**
 * Explicit server-side 5-field + public photo whitelist for unauthenticated QR scan responses.
 * Never passes through holderName, unit, location, or financial/valuation fields.
 */
export function toPublicAssetScanDto(raw: RawPublicAssetInput): PublicAssetScanDto {
  const hasPhoto = Boolean(raw.photoStorageKey && raw.qrToken);
  const versionSuffix =
    hasPhoto && raw.photoUpdatedAt ? `?v=${raw.photoUpdatedAt.getTime()}` : "";
  const photoUrl = hasPhoto
    ? `/api/scan/${encodeURIComponent(String(raw.qrToken))}/photo${versionSuffix}`
    : null;

  return {
    assetCode: String(raw.assetCode),
    name: String(raw.name),
    categoryName: String(raw.category.name),
    condition: String(raw.condition),
    status: String(raw.status),
    hasPhoto,
    photoUrl,
  };
}

/**
 * Extracts a valid 32-character QR token from a scanned full URL, relative `/scan/<token>` path,
 * or raw token string. Returns null if the scanned text does not contain a valid token format.
 */
export function extractQrTokenFromScanText(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (isValidQrTokenFormat(trimmed)) {
    return trimmed;
  }

  try {
    const url = trimmed.startsWith("/")
      ? new URL(trimmed, "https://local.invalid")
      : new URL(trimmed);
    const match = /^\/scan\/([A-Za-z0-9_-]{32})\/?$/.exec(url.pathname);
    if (match && isValidQrTokenFormat(match[1])) {
      return match[1];
    }
  } catch {
    return null;
  }

  return null;
}
