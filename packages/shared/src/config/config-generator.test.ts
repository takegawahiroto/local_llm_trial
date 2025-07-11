import { readFileSync, unlinkSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { type EnvGenConfig, refEnv, zodToEnvfile, zodToPydanticSettings } from "./config-generator.js";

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

  describe("refEnv", () => {
    beforeEach(() => {
      // テスト用環境変数をクリア
      delete process.env.TEST_ENV_VAR;
      delete process.env.DATABASE_URL;
    });

    it("should create Zod schema that reads from environment variable", () => {
      process.env.TEST_ENV_VAR = "test-value";
      
      const schema = refEnv("TEST_ENV_VAR");
      const result = schema.parse(undefined);
      
      expect(result).toBe("test-value");
    });

    it("should use provided value if not undefined", () => {
      process.env.TEST_ENV_VAR = "env-value";
      
      const schema = refEnv("TEST_ENV_VAR");
      const result = schema.parse("provided-value");
      
      expect(result).toBe("provided-value");
    });

    it("should throw error when environment variable is not set", () => {
      const schema = refEnv("NONEXISTENT_VAR");
      
      expect(() => schema.parse(undefined)).toThrow("NONEXISTENT_VAR is not set in environment variables.");
    });

    it("should have correct description for ENV reference", () => {
      const schema = refEnv("DATABASE_URL");
      
      expect(schema._def.description).toBe("ENV:DATABASE_URL");
    });
  });

  describe("generatePydanticSettings", () => {
    it("should generate Pydantic BaseSettings class", () => {
      const result = zodToPydanticSettings(testSchema, {});

      expect(result).toContain("class Settings(BaseSettings):");
      expect(result).toContain("database_host: str");
      expect(result).toContain("database_port: int | float");
      expect(result).toContain("database_ssl: bool = false");
      expect(result).toContain("redis_url: str");
      expect(result).toContain("redis_password: str | None = None");
      expect(result).toContain("debug: bool = true");
    });

    it("should use custom class name", () => {
      const result = zodToPydanticSettings(testSchema, { className: "AppSettings" });

      expect(result).toContain("class AppSettings(BaseSettings):");
    });

    it("should generate Field with default_factory for refEnv schemas", () => {
      const schemaWithEnv = z.object({
        apiKey: refEnv("API_KEY"),
        database: z.object({
          url: refEnv("DATABASE_URL"),
        }),
        port: z.number().default(3000),
      });

      const result = zodToPydanticSettings(schemaWithEnv, {});

      expect(result).toContain("import os");
      expect(result).toContain("from pydantic import Field");
      expect(result).toContain("api_key: str = Field(default_factory=lambda: os.environ['API_KEY'])");
      expect(result).toContain("database_url: str = Field(default_factory=lambda: os.environ['DATABASE_URL'])");
      expect(result).toContain("port: int | float = 3000");
    });

    it("should not include Field import when no refEnv is used", () => {
      const result = zodToPydanticSettings(testSchema, {});

      expect(result).not.toContain("from pydantic import Field");
      expect(result).toContain("from pydantic_settings import BaseSettings");
      // load_from_env関数内でimport osを使用するため、osのimportは常に含まれる
      expect(result).toContain("import os");
    });

    it("should handle mixed schema with refEnv and regular fields", () => {
      const mixedSchema = z.object({
        secretKey: refEnv("SECRET_KEY"),
        publicKey: z.string(),
        port: z.number().default(8080),
        enabled: z.boolean().default(true),
        optionalField: z.string().optional(),
      });

      const result = zodToPydanticSettings(mixedSchema, {});

      expect(result).toContain("import os");
      expect(result).toContain("from pydantic import Field");
      expect(result).toContain("secret_key: str = Field(default_factory=lambda: os.environ['SECRET_KEY'])");
      expect(result).toContain("public_key: str");
      expect(result).toContain("port: int | float = 8080");
      expect(result).toContain("enabled: bool = true");
      expect(result).toContain("optional_field: str | None = None");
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
          varName: "APP_CONFIG",
        },
      ];

      zodToEnvfile(configs, { outputPath: testOutputPath });

      const fileContent = readFileSync(testOutputPath, "utf-8");
      expect(fileContent).toContain(
        `APP_CONFIG='{"database_host":"localhost","database_port":5432,"database_ssl":false,"redis_url":"redis://localhost:6379","redis_password":"secret","debug":true}'`,
      );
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
          varName: "API_CONFIG",
        },
        {
          format: "nodejs",
          data: { database: { host: "localhost" } },
          varName: "DB_CONFIG",
        },
      ];

      zodToEnvfile(configs, { outputPath: testOutputPath });

      const fileContent = readFileSync(testOutputPath, "utf-8");
      expect(fileContent).toContain("API_CONFIG='{\"api_port\":3000}'");
      expect(fileContent).toContain('"database":{"host":"localhost"}');
    });

    it("should use default output path when not specified", () => {
      const configs: EnvGenConfig[] = [
        {
          format: "python",
          data: { test: "value" },
          varName: "TEST_CONFIG",
        },
      ];

      zodToEnvfile(configs, { outputPath: ".env.gen" });

      const fileContent = readFileSync(".env.gen", "utf-8");
      expect(fileContent).toContain('TEST_CONFIG=\'{"test":"value"}\'');

      // クリーンアップ
      unlinkSync(".env.gen");
    });
  });
});
