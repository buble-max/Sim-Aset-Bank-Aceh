import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  if (process.env.USE_TEST_DB === "true") {
    const testUrl = process.env.TEST_DATABASE_URL;
    if (!testUrl || new URL(testUrl).pathname.replace(/^\//, "") !== "asset_bank_test") {
      throw new Error("USE_TEST_DB=true requires TEST_DATABASE_URL pointing to asset_bank_test");
    }
    const sep = testUrl.includes("?") ? "&" : "?";
    return new PrismaClient({
      datasources: { db: { url: `${testUrl}${sep}connection_limit=2` } },
      log: ["error"],
    });
  }

  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
