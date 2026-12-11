import { getEnv } from "@/infrastructure/config/env";
import { isHttpsRequest } from "./client-ip";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface CsrfOptions {
  appUrl?: string;
  trustProxy?: boolean;
  requireJsonContentType?: boolean;
}

export type CsrfCheckResult = { ok: true } | { ok: false; reason: string };

function extractOrigin(headers: Headers): string | null {
  const origin = headers.get("origin")?.trim();
  if (origin && origin !== "null") {
    try {
      return new URL(origin).origin;
    } catch {
      return null;
    }
  }

  const referer = headers.get("referer")?.trim();
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      return null;
    }
  }

  return null;
}

export function validateCsrf(
  request: Request,
  options: CsrfOptions = {}
): CsrfCheckResult {
  const method = request.method.toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return { ok: true };
  }

  const appUrl = options.appUrl ?? getEnv().APP_URL;
  const trustProxy = options.trustProxy ?? getEnv().TRUST_PROXY;
  const requireJsonContentType = options.requireJsonContentType ?? true;

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(appUrl).origin);
  } catch {
    return { ok: false, reason: "Konfigurasi APP_URL tidak valid." };
  }

  const proto = isHttpsRequest(request.headers, appUrl, trustProxy) ? "https" : "http";
  const host =
    (trustProxy ? request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() : null) ||
    request.headers.get("host")?.trim();

  if (host) {
    try {
      allowedOrigins.add(new URL(`${proto}://${host}`).origin);
    } catch {
      // Ignore malformed host header
    }
  }

  const requestOrigin = extractOrigin(request.headers);
  if (!requestOrigin) {
    return {
      ok: false,
      reason: "Permintaan ditolak: header Origin/Referer wajib ada untuk operasi mutasi.",
    };
  }

  if (!allowedOrigins.has(requestOrigin)) {
    return {
      ok: false,
      reason: `Permintaan lintas-origin ditolak (${requestOrigin}).`,
    };
  }

  if (requireJsonContentType) {
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    const contentLength = request.headers.get("content-length");
    const hasBody = contentLength !== "0" && (contentType.length > 0 || method !== "DELETE");
    if (hasBody && !contentType.startsWith("application/json")) {
      return {
        ok: false,
        reason: "Content-Type harus application/json untuk endpoint mutasi.",
      };
    }
  }

  return { ok: true };
}
