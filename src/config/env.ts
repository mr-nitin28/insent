import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  SHORTLINK_BASE_URL: z.string().url().optional(),
  DASHBOARD_PASSWORD: z.string().min(6).optional(),
  META_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default("v22.0"),
  INSTAGRAM_APP_ID: z.string().min(1, "INSTAGRAM_APP_ID is required"),
  INSTAGRAM_APP_SECRET: z.string().min(1, "INSTAGRAM_APP_SECRET is required"),
  INSTAGRAM_WEBHOOK_VERIFY_TOKEN: z.string().min(1, "INSTAGRAM_WEBHOOK_VERIFY_TOKEN is required"),
  LINKEDIN_CLIENT_ID: z.string().min(1).optional(),
  LINKEDIN_CLIENT_SECRET: z.string().min(1).optional(),
  LINKEDIN_API_VERSION: z
    .string()
    .regex(/^\d{6}$/)
    .default("202610"),
  LINKEDIN_OAUTH_SCOPES: z
    .string()
    .default(
      "openid,profile,rw_organization_admin,r_organization_social,w_organization_social,r_organization_social_feed,w_organization_social_feed",
    ),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .length(64, "TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)")
    .regex(/^[0-9a-fA-F]+$/, "TOKEN_ENCRYPTION_KEY must be valid hex characters"),
  INTERNAL_CRON_SECRET: z
    .string()
    .min(8, "INTERNAL_CRON_SECRET must be at least 8 chars")
    .default("local-cron-secret-key-32chars"),
  CRON_SECRET: z.string().min(8).optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().default("https://placeholder.supabase.co"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).default("placeholder-anon-key"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).default("placeholder-service-role-key"),
});

export type Env = z.infer<typeof envSchema>;

function resolveAppUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "http://localhost:3000";
}

function parseEnv(): Env {
  const isBuildOrTest =
    process.env.NODE_ENV === "test" ||
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.npm_lifecycle_event === "build";

  const raw = {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_APP_URL: resolveAppUrl(),
    SHORTLINK_BASE_URL: process.env.SHORTLINK_BASE_URL || undefined,
    DASHBOARD_PASSWORD: process.env.DASHBOARD_PASSWORD || undefined,
    META_GRAPH_API_VERSION: process.env.META_GRAPH_API_VERSION || "v22.0",
    INSTAGRAM_APP_ID: process.env.INSTAGRAM_APP_ID || (isBuildOrTest ? "test-app-id" : undefined),
    INSTAGRAM_APP_SECRET:
      process.env.INSTAGRAM_APP_SECRET || (isBuildOrTest ? "test-app-secret" : undefined),
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN:
      process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN ||
      (isBuildOrTest ? "test-verify-token" : undefined),
    LINKEDIN_CLIENT_ID: process.env.LINKEDIN_CLIENT_ID || undefined,
    LINKEDIN_CLIENT_SECRET: process.env.LINKEDIN_CLIENT_SECRET || undefined,
    LINKEDIN_API_VERSION: process.env.LINKEDIN_API_VERSION || "202610",
    LINKEDIN_OAUTH_SCOPES: process.env.LINKEDIN_OAUTH_SCOPES || undefined,
    TOKEN_ENCRYPTION_KEY:
      process.env.TOKEN_ENCRYPTION_KEY ||
      (isBuildOrTest
        ? "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        : undefined),
    INTERNAL_CRON_SECRET:
      process.env.INTERNAL_CRON_SECRET ||
      process.env.CRON_SECRET ||
      "local-cron-secret-key-32chars",
    CRON_SECRET: process.env.CRON_SECRET || undefined,
    NEXT_PUBLIC_SUPABASE_URL:
      process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key",
    SUPABASE_SERVICE_ROLE_KEY:
      process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder-service-role-key",
  };

  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const errorDetails = result.error.errors
      .map((err) => `  - ${err.path.join(".")}: ${err.message}`)
      .join("\n");
    throw new Error(
      `\n❌ Invalid Environment Variables:\n${errorDetails}\n\nPlease check your .env or .env.example.\n`,
    );
  }
  return result.data;
}

export const env = parseEnv();

export function isLinkedInConfigured(): boolean {
  return Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET);
}
