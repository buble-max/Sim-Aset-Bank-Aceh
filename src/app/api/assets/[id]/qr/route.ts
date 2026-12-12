import { NextResponse } from "next/server";
import { getRequestScope, scopeNotFoundResponse } from "@/application/scope/branch-scope";
import { canPerform } from "@/domain/rbac";
import { prisma } from "@/infrastructure/db/prisma";
import { buildQrScanUrl, generateQrDataUrl } from "@/infrastructure/qr/qr-service";
import { requireApiAuth } from "@/infrastructure/security/api-guard";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (
    !canPerform(auth.user.role, "ASSET_VIEW_ALL") &&
    !canPerform(auth.user.role, "ASSET_VIEW_OWN_UNIT")
  ) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const { id } = await context.params;
  const { filters } = await getRequestScope(prisma, auth.user);

  const asset = await prisma.asset.findFirst({
    where: { id, ...filters.assets },
    include: {
      unit: { select: { code: true, name: true } },
      location: { select: { code: true, name: true } },
    },
  });

  if (!asset) {
    return scopeNotFoundResponse();
  }

  const [qrDataUrl] = await Promise.all([generateQrDataUrl(asset.qrToken)]);

  return NextResponse.json({
    assetCode: asset.assetCode,
    name: asset.name,
    unitCode: asset.unit.code,
    unitName: asset.unit.name,
    locationName: asset.location.name,
    scanUrl: buildQrScanUrl(asset.qrToken),
    qrDataUrl,
  });
}
