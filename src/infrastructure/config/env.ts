import { z } from "zod";

const booleanStringSchema = z
  .string()
  .optional()
  .transform((val) => val === "true" || val === "1");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: z
      .string()
      .url("APP_URL must be a valid URL")
      .transform((url) => url.replace(/\/+$/, "")),
    TRUST_PROXY: booleanStringSchema,
    SESSION_SECRET: z
      .string()
      .min(32, "SESSION_SECRET must be at least 32 characters"),
    DATABASE_URL: z
      .string()
      .min(1, "DATABASE_URL is required")
      .refine(
        (v) => v.startsWith("postgresql://") || v.startsWith("postgres://"),
        "DATABASE_URL must be a valid PostgreSQL connection string"
      ),
    MIGRATION_DATABASE_URL: z.string().optional(),
    TEST_DATABASE_URL: z.string().optional(),
    TEST_MIGRATION_DATABASE_URL: z.string().optional(),
    ALLOW_DEMO_SEED: booleanStringSchema,
    UPLOAD_DIR: z
      .string()
      .trim()
      .min(1)
      .default("./storage/asset-photos")
      .transform((dir) => dir.replace(/[\\/]+$/, "") || "./storage/asset-photos"),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === "production" && !data.APP_URL.startsWith("https://")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["APP_URL"],
        message: "APP_URL must use HTTPS in production",
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
