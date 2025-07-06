import { writeFileSync } from "node:fs";
import { z } from "zod";

// CamelCaseをSNAKE_CASEに変換
const toSnakeCase = (str: string): string => {
  return str
    .replace(/([A-Z])/g, "_$1")
    .toLowerCase()
    .replace(/^_/, "");
};

// Zodスキーマ → Pydantic BaseSettings生成
export const zodToPydanticSettings = <T extends z.ZodRawShape>(
  schema: z.ZodObject<T>,
  options: {
    className?: string;
    outputFile?: string;
  },
): string => {
  const { outputFile, className = "Settings" } = options;
  const generateFieldType = (zodType: z.ZodTypeAny): string => {
    if (zodType instanceof z.ZodString) {
      return "str";
    }
    if (zodType instanceof z.ZodNumber) {
      return "int | float";
    }
    if (zodType instanceof z.ZodBoolean) {
      return "bool";
    }
    if (zodType instanceof z.ZodOptional) {
      return `${generateFieldType(zodType._def.innerType)} | None = None`;
    }
    if (zodType instanceof z.ZodDefault) {
      const defaultValue = zodType._def.defaultValue();
      const innerType = generateFieldType(zodType._def.innerType);
      return `${innerType} = ${JSON.stringify(defaultValue)}`;
    }
    // 他の複雑な型の場合は文字列として扱う
    return "str";
  };

  const generateFields = (shape: z.ZodRawShape, prefix = ""): string[] => {
    const fields: string[] = [];

    for (const [key, zodType] of Object.entries(shape)) {
      const snakeKey = toSnakeCase(key).toUpperCase();
      const envKey = prefix ? `${prefix}_${snakeKey}` : snakeKey;

      if (zodType instanceof z.ZodObject) {
        // ネストしたオブジェクトは再帰的に処理
        fields.push(...generateFields(zodType.shape, envKey));
      } else {
        const fieldType = generateFieldType(zodType);
        fields.push(`    ${envKey}: ${fieldType}`);
      }
    }

    return fields;
  };

  const fields = generateFields(schema.shape);

  const code = `from pydantic_settings import BaseSettings
from typing import Optional


class ${className}(BaseSettings):
${fields.join("\n")}
`;

  if (outputFile) {
    console.log(`Writing Pydantic settings to ${outputFile}`);
    writeFileSync(outputFile, code);
  }
  return code;
};

// 環境変数生成設定（Union型で型安全に）
export type EnvGenConfig =
  | {
      format: "python";
      data: Record<string, unknown>;
    }
  | {
      format: "nodejs";
      data: Record<string, unknown>;
      varName: string;
    };

// 複数のオブジェクトから.env.genファイルを生成してファイル出力
export const zodToEnvfile = (
  configs: EnvGenConfig[],
  options: {
    outputPath?: string;
  },
): string => {
  const { outputPath } = options;
  const sections: string[] = [];

  for (const config of configs) {
    if (config.format === "python") {
      // Python形式（フラット環境変数）
      const envMapping = generateEnvMapping(config.data);
      const sectionContent = Object.entries(envMapping)
        .map(([key, value]) => `${key}=${value}`)
        .join("\n");
      sections.push(sectionContent);
    } else {
      // Node.js形式（JSON）
      const sectionContent = `${config.varName}='${JSON.stringify(config.data)}'`;
      sections.push(sectionContent);
    }
  }

  const fileContent = sections.join("\n\n");
  if (outputPath) {
    writeFileSync(outputPath, fileContent);
  }
  return fileContent;
};

// 型安全なネストオブジェクト → フラット環境変数変換
const generateEnvMapping = <T extends Record<string, unknown>>(
  config: T,
  prefix = "",
): Record<string, string> => {
  const result: Record<string, string> = {};

  const flatten = (obj: unknown, currentPrefix: string): void => {
    if (obj === null || obj === undefined) {
      return;
    }

    if (typeof obj === "object" && !Array.isArray(obj)) {
      for (const [key, value] of Object.entries(obj)) {
        const snakeKey = toSnakeCase(key).toUpperCase();
        const envKey = currentPrefix ? `${currentPrefix}_${snakeKey}` : snakeKey;
        flatten(value, envKey);
      }
    } else {
      result[currentPrefix] = String(obj);
    }
  };

  flatten(config, prefix);
  return result;
};
