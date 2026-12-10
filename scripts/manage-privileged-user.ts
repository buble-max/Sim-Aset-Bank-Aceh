import { PrismaClient, UserRole } from "@prisma/client";
import { hashPassword } from "../src/infrastructure/auth/password";

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function validateStrongPassword(password: string): string[] {
  const errors: string[] = [];
  if (password.length < 8) errors.push("minimal 8 karakter");
  if (!/[A-Z]/.test(password)) errors.push("harus mengandung huruf besar");
  if (!/[a-z]/.test(password)) errors.push("harus mengandung huruf kecil");
  if (!/[0-9]/.test(password)) errors.push("harus mengandung angka");
  return errors;
}

const VALID_ROLES: UserRole[] = [
  UserRole.ADMIN_ASET,
  UserRole.STAF_UNIT,
  UserRole.KEPALA_BAGIAN,
  UserRole.AUDITOR,
];

function parseRole(raw: string | undefined): UserRole {
  if (!raw || !VALID_ROLES.includes(raw as UserRole)) {
    throw new Error(`--role harus salah satu dari: ${VALID_ROLES.join(", ")}`);
  }
  return raw as UserRole;
}

function printUsage(): void {
  console.log(`
CLI Pengelola Akun Privileged — SIM Aset PT Bank Aceh Syariah

Penggunaan:
  bun run user:privileged --action create --nip <NIP> --name "<Nama>" --email <Email> --role <ROLE> --unit-code <CODE> --password "<Pass>"
  bun run user:privileged --action set-role --email <Email> --role <NEW_ROLE> [--notes "<Alasan>"]
  bun run user:privileged --action deactivate --email <Email> [--notes "<Alasan>"]

ROLE valid: ADMIN_ASET | STAF_UNIT | KEPALA_BAGIAN | AUDITOR
  `);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const action = getArg(args, "--action");
  if (!action || args.includes("--help")) {
    printUsage();
    process.exit(action ? 0 : 1);
  }

  const prisma = new PrismaClient();
  try {
    if (action === "create") {
      const nip = getArg(args, "--nip");
      const name = getArg(args, "--name");
      const email = getArg(args, "--email")?.toLowerCase().trim();
      const role = parseRole(getArg(args, "--role"));
      const unitCode = getArg(args, "--unit-code");
      const password = getArg(args, "--password");
      const notes = getArg(args, "--notes") ?? "Pembuatan akun melalui CLI pengelola sistem";

      if (!nip || !name || !email || !unitCode || !password) {
        throw new Error("Parameter wajib: --nip, --name, --email, --role, --unit-code, --password");
      }

      const pwErrors = validateStrongPassword(password);
      if (pwErrors.length > 0) {
        throw new Error(`Password tidak memenuhi kebijakan keamanan: ${pwErrors.join(", ")}`);
      }

      const unit = await prisma.unit.findUnique({ where: { code: unitCode } });
      if (!unit) {
        throw new Error(`Unit dengan kode "${unitCode}" tidak ditemukan.`);
      }

      const passwordHash = await hashPassword(password);
      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            nip,
            name,
            email,
            passwordHash,
            role,
            unitId: unit.id,
            isActive: true,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: null,
            actorLabel: "SYSTEM_CLI",
            action: "USER_CREATED",
            entityType: "USER",
            entityId: created.id,
            summary: `Akun ${created.email} (${created.role}) dibuat via CLI`,
            notes,
            metadata: {
              after: {
                nip: created.nip,
                name: created.name,
                email: created.email,
                role: created.role,
                unitCode: unit.code,
                isActive: created.isActive,
              },
            },
          },
        });
        return created;
      });

      console.log(`[OK] Akun berhasil dibuat: ${user.email} (${user.role}) [id=${user.id}]`);
      return;
    }

    if (action === "set-role") {
      const email = getArg(args, "--email")?.toLowerCase().trim();
      const newRole = parseRole(getArg(args, "--role"));
      const notes = getArg(args, "--notes") ?? "Perubahan peran melalui CLI pengelola sistem";

      if (!email) {
        throw new Error("Parameter wajib: --email, --role");
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      if (!existing) {
        throw new Error(`Pengguna dengan email "${email}" tidak ditemukan.`);
      }

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: existing.id },
          data: { role: newRole, isActive: true },
        });
        await tx.session.updateMany({
          where: { userId: existing.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            actorId: null,
            actorLabel: "SYSTEM_CLI",
            action: "USER_ROLE_CHANGED",
            entityType: "USER",
            entityId: existing.id,
            summary: `Peran akun ${existing.email} diubah dari ${existing.role} ke ${newRole}`,
            notes,
            metadata: {
              before: { role: existing.role, isActive: existing.isActive },
              after: { role: newRole, isActive: true },
            },
          },
        });
      });

      console.log(`[OK] Peran ${email} diubah: ${existing.role} -> ${newRole} (sesi aktif dicabut).`);
      return;
    }

    if (action === "deactivate") {
      const email = getArg(args, "--email")?.toLowerCase().trim();
      const notes = getArg(args, "--notes") ?? "Penonaktifan akun melalui CLI pengelola sistem";

      if (!email) {
        throw new Error("Parameter wajib: --email");
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      if (!existing) {
        throw new Error(`Pengguna dengan email "${email}" tidak ditemukan.`);
      }

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: existing.id },
          data: { isActive: false },
        });
        await tx.session.updateMany({
          where: { userId: existing.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            actorId: null,
            actorLabel: "SYSTEM_CLI",
            action: "USER_DEACTIVATED",
            entityType: "USER",
            entityId: existing.id,
            summary: `Akun ${existing.email} (${existing.role}) dinonaktifkan via CLI`,
            notes,
            metadata: {
              before: { isActive: existing.isActive },
              after: { isActive: false },
            },
          },
        });
      });

      console.log(`[OK] Akun ${email} dinonaktifkan dan semua sesi aktif dicabut.`);
      return;
    }

    throw new Error(`Aksi tidak dikenal: ${action}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[ERROR]", err instanceof Error ? err.message : err);
  process.exit(1);
});
