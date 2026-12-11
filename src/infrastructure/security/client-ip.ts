export function getClientIp(headers: Headers, trustProxy: boolean): string {
  if (!trustProxy) {
    return "local";
  }

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

export function isHttpsRequest(
  headers: Headers,
  appUrl: string,
  trustProxy: boolean
): boolean {
  if (appUrl.startsWith("https://")) {
    return true;
  }
  if (trustProxy) {
    const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    if (proto === "https") return true;
  }
  return false;
}
