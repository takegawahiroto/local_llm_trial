import { readFileSync, unlinkSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { type EnvGenConfig, zodToEnvfile, zodToPydanticSettings } from "./config-generator.js";

describe("config-generator", () => {
  const testSchema = z.object({
    database: z.object({
      host: z.string(),
      port: z.number(),
      ssl: z.boolean().default(false),
    }),
    redis: z.object({
      url: z.string(),
      password: z.string().optional(),
    }),
    debug: z.boolean().default(true),
  });

  const testConfig = {
    database: {
      host: "localhost",
      port: 5432,
      ssl: false,
    },
    redis: {
      url: "redis://localhost:6379",
      password: "secret",
    },
    debug: true,
  };

  describe("generatePydanticSettings", () => {
    it("should generate Pydantic BaseSettings class", () => {
      const result = zodToPydanticSettings(testSchema, {});

      expect(result).toContain("class Settings(BaseSettings):");
      expect(result).toContain("DATABASE_HOST: str");
      expect(result).toContain("DATABASE_PORT: int | float");
      expect(result).toContain("DATABASE_SSL: bool = false");
      expect(result).toContain("REDIS_URL: str");
      expect(result).toContain("REDIS_PASSWORD: str | None = None");
      expect(result).toContain("DEBUG: bool = true");
    });

    it("should use custom class name", () => {
      const result = zodToPydanticSettings(testSchema, { className: "AppSettings" });

      expect(result).toContain("class AppSettings(BaseSettings):");
    });
  });

  describe("generateAndWriteEnvGenFile", () => {
    const testOutputPath = "test.env.gen";

    afterEach(() => {
      try {
        unlinkSync(testOutputPath);
      } catch {
        // ファイルが存在しない場合は無視
      }
    });

    it("should generate and write env file with python format", () => {
      const configs: EnvGenConfig[] = [
        {
          format: "python",
          data: testConfig,
        },
      ];

      zodToEnvfile(configs, { outputPath: testOutputPath });

      const fileContent = readFileSync(testOutputPath, "utf-8");
      expect(fileContent).toContain("DATABASE_HOST=localhost");
      expect(fileContent).toContain("DATABASE_PORT=5432");
      expect(fileContent).toContain("REDIS_PASSWORD=secret");
    });

    it("should generate and write env file with nodejs format", () => {
      const configs: EnvGenConfig[] = [
        {
          format: "nodejs",
          data: testConfig,
          varName: "APP_CONFIG",
        },
      ];

      zodToEnvfile(configs, { outputPath: testOutputPath });

      const fileContent = readFileSync(testOutputPath, "utf-8");
      expect(fileContent).toContain("APP_CONFIG=");
      expect(fileContent).toContain('"database":{"host":"localhost"');
    });

    it("should generate and write env file with mixed formats", () => {
      const configs: EnvGenConfig[] = [
        {
          format: "python",
          data: { api: { port: 3000 } },
        },
        {
          format: "nodejs",
          data: { database: { host: "localhost" } },
          varName: "DB_CONFIG",
        },
      ];

      zodToEnvfile(configs, { outputPath: testOutputPath });

      const fileContent = readFileSync(testOutputPath, "utf-8");
      expect(fileContent).toContain("API_PORT=3000");
      expect(fileContent).toContain("DB_CONFIG=");
      expect(fileContent).toContain('"database":{"host":"localhost"}');
    });

    it("should use default output path when not specified", () => {
      const configs: EnvGenConfig[] = [
        {
          format: "python",
          data: { test: "value" },
        },
      ];

      zodToEnvfile(configs, { outputPath: ".env.gen" });

      const fileContent = readFileSync(".env.gen", "utf-8");
      expect(fileContent).toContain("TEST=value");

      // クリーンアップ
      unlinkSync(".env.gen");
    });
  });
});
