import { writeFileSync } from "node:fs";
import { z } from "zod";

// CamelCaseをSNAKE_CASEに変換
const toSnakeCase = (str: string): string => {
  return str
    .replace(/([A-Z])/g, "_$1")
    .toLowerCase()
    .replace(/^_/, "");
};

/**
 * 個別の環境変数参照をするためのZodスキーマを生成します。
 *
 * @param envName 環境変数の名前
 * @returns Zodスキーマ
 */
export const refEnv = (envName: string) => {
  return z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined) {
        const envValue = process.env[envName];
        if (envValue === undefined) {
          throw new Error(`${envName} is not set in environment variables.`);
        }
        return envValue;
      }
      return val;
    })
    .describe(`ENV:${envName}`);
};

// Zodスキーマ → Pydantic BaseSettings生成
export const zodToPydanticSettings = <T extends z.ZodRawShape>(
  schema: z.ZodObject<T>,
  options: {
    className?: string;
    outputFile?: string;
  },
): string => {
  let hasEnvRef = false;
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
    if (zodType instanceof z.ZodEffects) {
      const description = zodType._def.description;
      if (description?.startsWith("ENV:")) {
        hasEnvRef = true;
        const envName = description.slice(4);
        return `str = Field(default_factory=lambda: os.environ['${envName}'])`;
      }
    }
    // 他の複雑な型の場合は文字列として扱う
    throw new Error("Unsupported Zod type");
  };

  const generateFields = (shape: z.ZodRawShape, prefix = ""): string[] => {
    const fields: string[] = [];

    for (const [key, zodType] of Object.entries(shape)) {
      const snakeKey = toSnakeCase(key);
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

  const importForRefEnv = hasEnvRef ? "import os\nfrom pydantic import Field\n" : "";

  const code = `${importForRefEnv}from pydantic_settings import BaseSettings


class ${className}(BaseSettings):
${fields.join("\n")}


def load_from_env(var_name: str) -> ${className}:
    import os

    return ${className}.model_validate_json(os.environ[var_name])


def load_from_ssm(parameter_name: str, endpoint: str | None = None) -> ${className}:
    import boto3

    ssm = boto3.client('ssm', endpoint_url=endpoint)
    response = ssm.get_parameter(Name=parameter_name, WithDecryption=True)
    if 'Parameter' not in response or 'Value' not in response['Parameter']:
        raise ValueError(f"Parameter {parameter_name} not found or has no value.")
    return ${className}.model_validate_json(response['Parameter']['Value'])
`;

  if (outputFile) {
    console.log(`Writing Pydantic settings to ${outputFile}`);
    writeFileSync(outputFile, code);
  }
  return code;
};

// 環境変数生成設定（Union型で型安全に）
export type EnvGenConfig = {
  format: "python" | "nodejs";
  data: Record<string, unknown>;
  varName: string;
};

// 複数のオブジェクトから.env.genファイルを生成してファイル出力
export const zodToEnvfile = (
  configs: EnvGenConfig[],
  options: {
    outputPath?: string;
    extraVars?: Record<string, string>;
  },
): string => {
  const { outputPath } = options;
  const sections: string[] = [];

  for (const config of configs) {
    if (config.format === "python") {
      // pythonフォーマット(階層化を解除)
      const envMapping = generateEnvMapping(config.data);
      const sectionContent = `${config.varName}='${JSON.stringify(envMapping)}'`;
      sections.push(sectionContent);
    } else {
      // Node.js形式（JSON）
      const sectionContent = `${config.varName}='${JSON.stringify(config.data)}'`;
      sections.push(sectionContent);
    }
  }
  for (const [key, value] of Object.entries(options.extraVars || {})) {
    const sectionContent = `${key}='${value}'`;
    sections.push(sectionContent);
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
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};

  const flatten = (obj: unknown, currentPrefix: string): void => {
    if (obj === null || obj === undefined) {
      return;
    }

    if (typeof obj === "object" && !Array.isArray(obj)) {
      for (const [key, value] of Object.entries(obj)) {
        const snakeKey = toSnakeCase(key);
        const envKey = currentPrefix ? `${currentPrefix}_${snakeKey}` : snakeKey;
        flatten(value, envKey);
      }
    } else {
      result[currentPrefix] = obj;
    }
  };

  flatten(config, prefix);
  return result;
};
