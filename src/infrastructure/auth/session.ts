import { createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { PrismaClient } from "@prisma/client";
import type { DomainUserRole } from "@/domain/rbac";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";

export const SESSION_COOKIE_NAME = "bas_session";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

export interface AuthenticatedUser {
  id: string;
  nip: string;
  name: string;
  email: string;
  role: DomainUserRole;
  unitId: string;
  unitCode: string;
  unitName: string;
  unitType: "KANTOR_PUSAT" | "KANTOR_CABANG" | "DIVISI" | "KCP";
}

export interface CreateSessionMeta {
  secret?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  ttlMs?: number;
}

export function hashSessionToken(rawToken: string, secret: string): string {
  return createHmac("sha256", secret).update(rawToken).digest("hex");
}

export async function createSession(
  prismaClient: PrismaClient,
  userId: string,
  meta: CreateSessionMeta = {}
): Promise<{ rawToken: string; expiresAt: Date; sessionId: string }> {
  const secret = meta.secret ?? getEnv().SESSION_SECRET;
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken, secret);
  const expiresAt = new Date(Date.now() + (meta.ttlMs ?? SESSION_TTL_MS));

  const session = await prismaClient.session.create({
    data: {
      tokenHash,
      userId,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
      expiresAt,
    },
  });

  return { rawToken, expiresAt, sessionId: session.id };
}

export async function resolveSessionUser(
  prismaClient: PrismaClient,
  rawToken: string | undefined | null,
  secret?: string
): Promise<AuthenticatedUser | null> {
  if (!rawToken || rawToken.length < 16) {
    return null;
  }

  const effectiveSecret = secret ?? getEnv().SESSION_SECRET;
  const tokenHash = hashSessionToken(rawToken, effectiveSecret);

  const session = await prismaClient.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          unit: {
            select: { id: true, code: true, name: true, type: true },
          },
        },
      },
    },
  });

  if (!session) return null;
  if (session.revokedAt !== null) return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  if (!session.user.isActive || session.user.accountStatus !== "AKTIF") return null;

  return {
    id: session.user.id,
    nip: session.user.nip,
    name: session.user.name,
    email: session.user.email,
    role: session.user.role as DomainUserRole,
    unitId: session.user.unitId,
    unitCode: session.user.unit.code,
    unitName: session.user.unit.name,
    unitType: session.user.unit.type,
  };
}

export async function revokeSessionByToken(
  prismaClient: PrismaClient,
  rawToken: string | undefined | null,
  secret?: string
): Promise<void> {
  if (!rawToken) return;
  const effectiveSecret = secret ?? getEnv().SESSION_SECRET;
  const tokenHash = hashSessionToken(rawToken, effectiveSecret);

  await prismaClient.session.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllUserSessions(
  prismaClient: PrismaClient,
  userId: string
): Promise<void> {
  await prismaClient.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function extractSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(v.join("="));
    }
  }
  return null;
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return resolveSessionUser(prisma, rawToken);
}

export function getSessionCookieOptions(expiresAt: Date, secure: boolean) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    expires: expiresAt,
  };
}
