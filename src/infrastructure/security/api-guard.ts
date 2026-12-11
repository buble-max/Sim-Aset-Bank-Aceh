import { NextResponse } from "next/server";
import { canPerform, type Permission } from "@/domain/rbac";
import {
  extractSessionTokenFromRequest,
  resolveSessionUser,
  type AuthenticatedUser,
} from "@/infrastructure/auth/session";
import { prisma } from "@/infrastructure/db/prisma";
import { validateCsrf } from "./csrf";

export interface ApiGuardOptions {
  permission?: Permission;
  requireJson?: boolean;
}

export type ApiGuardResult =
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; response: NextResponse };

export async function requireApiAuth(
  request: Request,
  options: ApiGuardOptions = {}
): Promise<ApiGuardResult> {
  const csrf = validateCsrf(request, {
    requireJsonContentType: options.requireJson ?? true,
  });
  if (!csrf.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: csrf.reason }, { status: 403 }),
    };
  }

  const rawToken = extractSessionTokenFromRequest(request);
  const user = await resolveSessionUser(prisma, rawToken);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi tidak valid atau telah berakhir. Silakan masuk kembali." },
        { status: 401 }
      ),
    };
  }

  if (options.permission && !canPerform(user.role, options.permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Anda tidak memiliki izin untuk mengakses tindakan ini." },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user };
}
