import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { createConfig } from "../config.js";

describe("Configuration Module (Zod)", () => {
  const minimalValidEnv: Record<string, string> = {
    ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    INTERNAL_SERVICE_KEY: "internal-n8n-secret-key",
    JWT_SECRET: "portal-jwt-secret-key",
    GEMINI_API_KEY: "gemini-api-key-123",
  };

  it("should parse minimal valid configuration with sensible defaults", () => {
    const config = createConfig(minimalValidEnv);

    expect(config.PORT).toBe(3000);
    expect(config.DATABASE_PATH).toBe("./data/app.db");
    expect(config.ENCRYPTION_KEY).toBe(minimalValidEnv.ENCRYPTION_KEY);
    expect(config.INTERNAL_SERVICE_KEY).toBe("internal-n8n-secret-key");
    expect(config.JWT_SECRET).toBe("portal-jwt-secret-key");
    expect(config.GEMINI_API_KEY).toBe("gemini-api-key-123");
    expect(config.MAX_VIDEO_DURATION_SECONDS).toBe(600);
    expect(config.MAX_VIDEO_SIZE_MB).toBe(150);
    expect(config.GITHUB_CLIENT_ID).toBeUndefined();
    expect(config.GITHUB_CLIENT_SECRET).toBeUndefined();
    expect(config.GITHUB_CALLBACK_URL).toBeUndefined();
    expect(config.TEMP_DIR).toBe("/tmp/video-analyzer");
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.LOG_FORMAT).toBe("text");
  });

  it("should parse custom environment variables with proper coercion", () => {
    const customEnv: Record<string, string> = {
      ...minimalValidEnv,
      PORT: "8080",
      DATABASE_PATH: "/app/data/custom.db",
      GITHUB_CLIENT_ID: "gh-client-123",
      GITHUB_CLIENT_SECRET: "gh-secret-456",
      GITHUB_CALLBACK_URL: "https://example.com/api/oauth/github/callback",
      MAX_VIDEO_DURATION_SECONDS: "900",
      MAX_VIDEO_SIZE_MB: "250",
      TEMP_DIR: "/var/tmp/analyzer",
      LOG_LEVEL: "debug",
      LOG_FORMAT: "json",
    };

    const config = createConfig(customEnv);

    expect(config.PORT).toBe(8080);
    expect(config.DATABASE_PATH).toBe("/app/data/custom.db");
    expect(config.GITHUB_CLIENT_ID).toBe("gh-client-123");
    expect(config.GITHUB_CLIENT_SECRET).toBe("gh-secret-456");
    expect(config.GITHUB_CALLBACK_URL).toBe("https://example.com/api/oauth/github/callback");
    expect(config.MAX_VIDEO_DURATION_SECONDS).toBe(900);
    expect(config.MAX_VIDEO_SIZE_MB).toBe(250);
    expect(config.TEMP_DIR).toBe("/var/tmp/analyzer");
    expect(config.LOG_LEVEL).toBe("debug");
    expect(config.LOG_FORMAT).toBe("json");
  });

  it("should correctly handle boolean edge cases", () => {
    const falsyEnv = {
      ...minimalValidEnv,
      DB_LOGGING: "FALSE",
      DB_SYNCHRONIZE: "0",
    };
    const parsedFalsy = createConfig(falsyEnv);
    expect(parsedFalsy.DB_LOGGING).toBe(false);
    expect(parsedFalsy.DB_SYNCHRONIZE).toBe(false);

    const truthyEnv = {
      ...minimalValidEnv,
      DB_LOGGING: "TRUE",
      DB_SYNCHRONIZE: "true",
    };
    const parsedTruthy = createConfig(truthyEnv);
    expect(parsedTruthy.DB_LOGGING).toBe(true);
    expect(parsedTruthy.DB_SYNCHRONIZE).toBe(true);
  });

  it("should treat empty string for optional fields as undefined", () => {
    const envWithEmptyOptionals = {
      ...minimalValidEnv,
      GITHUB_CLIENT_ID: "",
      GITHUB_CALLBACK_URL: "",
      WEBHOOK_URL: "",
    };

    const config = createConfig(envWithEmptyOptionals);
    expect(config.GITHUB_CLIENT_ID).toBeUndefined();
    expect(config.GITHUB_CALLBACK_URL).toBeUndefined();
    expect(config.WEBHOOK_URL).toBeUndefined();
  });

  it("should fail when required secrets are missing or invalid", () => {
    expect(() => createConfig({ ...minimalValidEnv, ENCRYPTION_KEY: undefined })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, ENCRYPTION_KEY: "too-short" })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, INTERNAL_SERVICE_KEY: undefined })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, JWT_SECRET: undefined })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, GEMINI_API_KEY: undefined })).toThrowError(ZodError);
  });

  it("should fail when PORT or guardrails are invalid", () => {
    expect(() => createConfig({ ...minimalValidEnv, PORT: "-1" })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, PORT: "abc" })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, MAX_VIDEO_DURATION_SECONDS: "0" })).toThrowError(ZodError);
    expect(() => createConfig({ ...minimalValidEnv, MAX_VIDEO_SIZE_MB: "-10" })).toThrowError(ZodError);
  });

  it("should fail when URLs are invalid", () => {
    expect(() => createConfig({ ...minimalValidEnv, GITHUB_CALLBACK_URL: "not-a-valid-url" })).toThrowError(ZodError);
  });
});
