import { z } from "zod";
import type { Config } from "./types/config.js";

const booleanEnvSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((val) => {
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const normalized = val.trim().toLowerCase();
      return normalized === "true" || normalized === "1";
    }
    return false;
  });

const optionalUrlSchema = z
  .string()
  .optional()
  .transform((val) => {
    const trimmed = val?.trim();
    return trimmed === "" ? undefined : trimmed;
  })
  .pipe(z.url().optional());

const optionalStringSchema = z
  .string()
  .optional()
  .transform((val) => {
    const trimmed = val?.trim();
    return trimmed === "" ? undefined : trimmed;
  });

export const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("0.0.0.0"),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:3002"),
  FRONTEND_URL: optionalUrlSchema,
  DATABASE_PATH: z.string().min(1).default("./data/app.db"),
  DB_DATABASE: z.string().min(1).default("database.sqlite"),
  DB_LOGGING: booleanEnvSchema.default(false),
  DB_SYNCHRONIZE: booleanEnvSchema.default(false),

  // Security & Auth
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be a 64-character hex string"),
  INTERNAL_SERVICE_KEY: z.string().min(1, "INTERNAL_SERVICE_KEY is required"),
  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  EXTENSION_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),

  // OpenRouter / Gemini AI
  GEMINI_API_KEY: optionalStringSchema,
  OPENROUTER_EMBEDDING_MODEL: z.string().min(1).default("google/gemini-embedding-001"),

  // GitHub OAuth
  GITHUB_CLIENT_ID: optionalStringSchema,
  GITHUB_CLIENT_SECRET: optionalStringSchema,
  GITHUB_CALLBACK_URL: optionalUrlSchema,

  // Media Guardrails
  MAX_VIDEO_DURATION_SECONDS: z.coerce.number().int().positive().default(600),
  MAX_VIDEO_SIZE_MB: z.coerce.number().int().positive().default(150),

  // Legacy fields retained until Task 05/08 migration completes
  API_BEARER_TOKEN: z.string().min(1).default("legacy-dev-token"),
  WHISPER_URL: z.url().default("https://openrouter.ai/api/v1"),
  WHISPER_MODEL: z.string().min(1).default("openai/whisper-large-v3"),
  OPENROUTER_API_KEY: z.string().min(1).default("legacy-openrouter-key"),
  OPENROUTER_MODEL: z.string().min(1).default("google/gemini-2.5-flash"),
  WEBHOOK_URL: optionalUrlSchema,
  WEBHOOK_AUTH_HEADER: z.string().min(1).default("X-N8N-Webhook-Token"),
  WEBHOOK_AUTH_TOKEN: optionalStringSchema,

  TEMP_DIR: z.string().min(1).default("/tmp/video-analyzer"),
  MAX_CONCURRENT_JOBS: z.coerce.number().int().positive().default(3),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
  LOG_FORMAT: z.enum(["text", "json"]).default("text"),
});

export type { Config } from "./types/config.js";

export function createConfig(env: Record<string, string | undefined> = process.env): Config {
  return configSchema.parse(env);
}

let activeConfig: Config | null = null;

export function getConfig(): Config {
  if (!activeConfig) {
    activeConfig = createConfig(process.env);
  }
  return activeConfig;
}
