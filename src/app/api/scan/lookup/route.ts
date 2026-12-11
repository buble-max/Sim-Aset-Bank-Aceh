import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveAccessibleUnitIds } from "@/application/assets/unit-scope";
import { canPerform } from "@/domain/rbac";
import { prisma } from "@/infrastructure/db/prisma";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

const lookupSchema = z.object({
  assetCode: z
    .string()
    .trim()
    .min(5, "Kode aset minimal 5 karakter (contoh: BAS-ELK-2026-0001).")
    .max(40)
    .transform((v) => v.toUpperCase()),
});

/**
 * Manual asset code lookup fallback for in-app scanner.
 * Strictly requires authentication + CSRF guard to prevent unauthenticated sequential enumeration.
 */
export async function POST(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (
    !canPerform(auth.user.role, "ASSET_VIEW_ALL") &&
    !canPerform(auth.user.role, "ASSET_VIEW_OWN_UNIT")
  ) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = lookupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Format kode aset tidak valid." },
      { status: 400 }
    );
  }

  const asset = await prisma.asset.findUnique({
    where: { assetCode: parsed.data.assetCode },
    select: { id: true, assetCode: true, qrToken: true, unitId: true },
  });

  if (!asset) {
    return NextResponse.json({ error: "Aset dengan kode tersebut tidak ditemukan." }, { status: 404 });
  }

  const accessibleUnits = await resolveAccessibleUnitIds(prisma, auth.user);
  if (accessibleUnits && !accessibleUnits.includes(asset.unitId)) {
    return NextResponse.json(
      { error: "Anda tidak memiliki izin mengakses aset dari unit lain." },
      { status: 403 }
    );
  }

  return NextResponse.json({
    id: asset.id,
    assetCode: asset.assetCode,
    redirectUrl: `/scan/${asset.qrToken}`,
  });
}
