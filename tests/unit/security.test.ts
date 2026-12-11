import { beforeEach, describe, expect, test } from "bun:test";
import {
  DEFAULT_SCRYPT_PARAMS,
  hashPassword,
  verifyPassword,
  verifyPasswordDummy,
} from "@/infrastructure/auth/password";
import { getClientIp, isHttpsRequest } from "@/infrastructure/security/client-ip";
import { validateCsrf } from "@/infrastructure/security/csrf";
import {
  checkRateLimit,
  consumeRateLimit,
  recordRateLimitHit,
  resetRateLimitStore,
} from "@/infrastructure/security/rate-limit";

describe("Password hashing (scrypt)", () => {
  test("embeds scrypt (N, r, p) parameters and verifies with constant-time check", async () => {
    const hash = await hashPassword("BankAceh2026!");
    expect(hash.startsWith(`scrypt$N=${DEFAULT_SCRYPT_PARAMS.N},r=${DEFAULT_SCRYPT_PARAMS.r},p=${DEFAULT_SCRYPT_PARAMS.p}$`)).toBe(
      true
    );
    expect(await verifyPassword("BankAceh2026!", hash)).toBe(true);
    expect(await verifyPassword("WrongPass2026!", hash)).toBe(false);
  });

  test("honors custom (N, r, p) parameters embedded in stored hash", async () => {
    const customHash = await hashPassword("CustomCost2026!", { N: 4096, r: 8, p: 1 });
    expect(customHash.startsWith("scrypt$N=4096,r=8,p=1$")).toBe(true);
    expect(await verifyPassword("CustomCost2026!", customHash)).toBe(true);
    expect(await verifyPassword("OtherPass2026!", customHash)).toBe(false);
  });

  test("verifyPasswordDummy executes scrypt derivation and always returns false", async () => {
    const result = await verifyPasswordDummy("AnyPassword2026!");
    expect(result).toBe(false);
  });
});

describe("Client IP & reverse proxy detection", () => {
  test("respects CF-Connecting-IP and X-Forwarded-For only when TRUST_PROXY=true", () => {
    const headers = new Headers({
      "cf-connecting-ip": "203.0.113.10",
      "x-forwarded-for": "198.51.100.7, 10.0.0.1",
      "x-forwarded-proto": "https",
    });

    expect(getClientIp(headers, true)).toBe("203.0.113.10");
    expect(getClientIp(headers, false)).toBe("local");
    expect(isHttpsRequest(headers, "http://localhost:3000", true)).toBe(true);
    expect(isHttpsRequest(headers, "http://localhost:3000", false)).toBe(false);
    expect(isHttpsRequest(new Headers(), "https://aset.example.com", false)).toBe(true);
  });
});

describe("CSRF Guard (Origin/Host + Content-Type)", () => {
  const opts = { appUrl: "https://aset.bankaceh.example", trustProxy: true };

  test("allows safe GET requests without Origin", () => {
    const req = new Request("https://aset.bankaceh.example/api/assets", { method: "GET" });
    expect(validateCsrf(req, opts)).toEqual({ ok: true });
  });

  test("rejects POST with mismatched cross-origin Origin header", () => {
    const req = new Request("https://aset.bankaceh.example/api/assets", {
      method: "POST",
      headers: {
        origin: "https://evil.attacker.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Test" }),
    });
    const res = validateCsrf(req, opts);
    expect(res.ok).toBe(false);
  });

  test("rejects POST missing both Origin and Referer headers", () => {
    const req = new Request("https://aset.bankaceh.example/api/assets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Test" }),
    });
    const res = validateCsrf(req, opts);
    expect(res.ok).toBe(false);
  });

  test("rejects POST with simple form Content-Type on JSON endpoint", () => {
    const req = new Request("https://aset.bankaceh.example/api/assets", {
      method: "POST",
      headers: {
        origin: "https://aset.bankaceh.example",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "a=1",
    });
    const res = validateCsrf(req, opts);
    expect(res.ok).toBe(false);
  });

  test("accepts same-origin POST matching APP_URL or X-Forwarded-Host with JSON", () => {
    const req = new Request("https://aset.bankaceh.example/api/assets", {
      method: "POST",
      headers: {
        origin: "https://aset.bankaceh.example",
        "x-forwarded-host": "aset.bankaceh.example",
        "x-forwarded-proto": "https",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Test" }),
    });
    expect(validateCsrf(req, opts)).toEqual({ ok: true });
  });
});

describe("Sliding-window Rate Limiter", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  test("blocks 6th failed login attempt within 15 minutes with retryAfterSeconds > 0", () => {
    const windowMs = 15 * 60 * 1000;
    const now = 1_700_000_000_000;

    for (let i = 0; i < 5; i++) {
      expect(checkRateLimit("login_fail", "1.2.3.4:admin", 5, windowMs, now + i * 1000).allowed).toBe(
        true
      );
      recordRateLimitHit("login_fail", "1.2.3.4:admin", windowMs, now + i * 1000);
    }

    const blocked = checkRateLimit("login_fail", "1.2.3.4:admin", 5, windowMs, now + 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // After window passes, allowed again
    const afterWindow = checkRateLimit(
      "login_fail",
      "1.2.3.4:admin",
      5,
      windowMs,
      now + windowMs + 10_000
    );
    expect(afterWindow.allowed).toBe(true);
  });

  test("blocks 31st public scan request within 1 minute", () => {
    const windowMs = 60 * 1000;
    const now = 1_700_000_000_000;

    for (let i = 0; i < 30; i++) {
      expect(consumeRateLimit("public_scan", "1.2.3.4", 30, windowMs, now + i * 100).allowed).toBe(
        true
      );
    }

    const blocked = consumeRateLimit("public_scan", "1.2.3.4", 30, windowMs, now + 5000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });
});
