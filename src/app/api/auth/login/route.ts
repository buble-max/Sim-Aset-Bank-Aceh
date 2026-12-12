import { NextResponse } from "next/server";
import { UserAccountStatus } from "@prisma/client";
import { z } from "zod";
import { auditScopeFromUnit } from "@/application/scope/branch-scope";
import { verifyPassword, verifyPasswordDummy } from "@/infrastructure/auth/password";
import { createSession, getSessionCookieOptions } from "@/infrastructure/auth/session";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { getClientIp, isHttpsRequest } from "@/infrastructure/security/client-ip";
import { validateCsrf } from "@/infrastructure/security/csrf";
import {
  checkRateLimit,
  clearRateLimitKey,
  consumeRateLimit,
  recordRateLimitHit,
} from "@/infrastructure/security/rate-limit";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_PER_ACCOUNT = 5;
const MAX_ATTEMPTS_PER_IP = 20;

const loginSchema = z.object({
  identifier: z.string().trim().min(3, "Email atau NIP wajib diisi."),
  password: z.string().min(1, "Password wajib diisi."),
});

export async function POST(request: Request) {
  const csrf = validateCsrf(request, { requireJsonContentType: true });
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const env = getEnv();
  const clientIp = getClientIp(request.headers, env.TRUST_PROXY);

  const ipLimit = consumeRateLimit("login_ip", clientIp, MAX_ATTEMPTS_PER_IP, LOGIN_WINDOW_MS);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan masuk. Coba lagi beberapa saat." },
      {
        status: 429,
        headers: { "Retry-After": String(ipLimit.retryAfterSeconds) },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan JSON tidak valid." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data masuk tidak valid." },
      { status: 400 }
    );
  }

  const identifierRaw = parsed.data.identifier;
  const identifierLower = identifierRaw.toLowerCase();
  const failKey = `${clientIp}:${identifierLower}`;

  const failCheck = checkRateLimit("login_fail", failKey, MAX_FAILED_PER_ACCOUNT, LOGIN_WINDOW_MS);
  if (!failCheck.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak percobaan gagal. Silakan tunggu ${Math.ceil(
          failCheck.retryAfterSeconds / 60
        )} menit sebelum mencoba kembali.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(failCheck.retryAfterSeconds) },
      }
    );
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: identifierLower }, { nip: identifierRaw }],
    },
    include: {
      unit: { select: { id: true, code: true, name: true, type: true, parentUnitId: true } },
    },
  });

  if (!user || !user.isActive || user.accountStatus !== UserAccountStatus.AKTIF) {
    await verifyPasswordDummy(parsed.data.password);
    recordRateLimitHit("login_fail", failKey, LOGIN_WINDOW_MS);
    return NextResponse.json({ error: "Email/NIP atau password salah." }, { status: 401 });
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    recordRateLimitHit("login_fail", failKey, LOGIN_WINDOW_MS);
    return NextResponse.json({ error: "Email/NIP atau password salah." }, { status: 401 });
  }

  clearRateLimitKey("login_fail", failKey);

  const userAgent = request.headers.get("user-agent") ?? null;
  const session = await createSession(prisma, user.id, {
    ipAddress: clientIp,
    userAgent,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const auditScope = auditScopeFromUnit(user.unit);
  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      actorLabel: `${user.name} (${user.nip})`,
      action: "USER_LOGIN",
      entityType: "USER",
      entityId: user.id,
      summary: `${user.email} (${user.role}) masuk ke sistem`,
      ipAddress: clientIp,
      ...auditScope,
    },
  });

  const secure = env.NODE_ENV === "production" || isHttpsRequest(request.headers, env.APP_URL, env.TRUST_PROXY);
  const response = NextResponse.json({
    user: {
      id: user.id,
      nip: user.nip,
      name: user.name,
      email: user.email,
      role: user.role,
      unitId: user.unitId,
      unitCode: user.unit.code,
      unitName: user.unit.name,
    },
  });

  response.cookies.set({
    ...getSessionCookieOptions(session.expiresAt, secure),
    value: session.rawToken,
  });

  return response;
}
