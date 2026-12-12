import { NextResponse } from "next/server";
import { resolveAuditScope } from "@/application/scope/branch-scope";
import {
  extractSessionTokenFromRequest,
  getSessionCookieOptions,
  resolveSessionUser,
  revokeSessionByToken,
} from "@/infrastructure/auth/session";
import { getEnv } from "@/infrastructure/config/env";
import { prisma } from "@/infrastructure/db/prisma";
import { getClientIp, isHttpsRequest } from "@/infrastructure/security/client-ip";
import { validateCsrf } from "@/infrastructure/security/csrf";

export async function POST(request: Request) {
  const csrf = validateCsrf(request, { requireJsonContentType: false });
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const env = getEnv();
  const rawToken = extractSessionTokenFromRequest(request);
  const user = await resolveSessionUser(prisma, rawToken);

  if (rawToken) {
    await revokeSessionByToken(prisma, rawToken);
  }

  if (user) {
    const auditScope = await resolveAuditScope(prisma, user.unitId);
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        actorLabel: `${user.name} (${user.nip})`,
        action: "USER_LOGOUT",
        entityType: "USER",
        entityId: user.id,
        summary: `${user.email} keluar dari sistem`,
        ipAddress: getClientIp(request.headers, env.TRUST_PROXY),
        ...auditScope,
      },
    });
  }

  const secure = env.NODE_ENV === "production" || isHttpsRequest(request.headers, env.APP_URL, env.TRUST_PROXY);
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    ...getSessionCookieOptions(new Date(0), secure),
    value: "",
    maxAge: 0,
  });

  return response;
}
