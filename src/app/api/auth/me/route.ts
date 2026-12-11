import { NextResponse } from "next/server";
import { extractSessionTokenFromRequest, resolveSessionUser } from "@/infrastructure/auth/session";
import { prisma } from "@/infrastructure/db/prisma";

export async function GET(request: Request) {
  const rawToken = extractSessionTokenFromRequest(request);
  const user = await resolveSessionUser(prisma, rawToken);

  if (!user) {
    return NextResponse.json({ error: "Tidak terautentikasi." }, { status: 401 });
  }

  return NextResponse.json({ user });
}
