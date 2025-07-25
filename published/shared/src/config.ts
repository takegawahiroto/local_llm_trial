import { writeFileSync } from "node:fs";

import { z } from "zod";

/**
 * ZodスキーマをPydantic Settingsクラスに変換する関数
 *
 * @param schema - Zodスキーマオブジェクト
 * @param options - オプションオブジェクト
 * @param options.className - 生成するクラスの名前（デフォルトは "Settings"）
 * @param options.outputFile - 生成したコードを出力するファイルパス（指定しない場合はコンソールに出力）
 * @return 生成されたPydanticの設定クラスのコード
 */
export const zodToPydanticSettings = async <
  T extends {
    [key: string]:
      | z.ZodString
      | z.ZodOptional<z.ZodString>
      | z.ZodDefault<z.ZodOptional<z.ZodString>>;
  },
>(
  schema: z.ZodObject<T>,
  options: {
    className?: string;
    outputFile?: string;
  },
): Promise<string> => {
  const className = options.className ?? "Settings";
  const fields = Object.entries(schema.shape).map(([key, value]) => {
    if (value instanceof z.ZodOptional) {
      const innerType = value._def.innerType;
      if (innerType instanceof z.ZodString) {
        return `${key}: str | None = None`;
      } else {
        throw new Error(`Unsupported type for optional field: ${innerType}`);
      }
    }

    if (value instanceof z.ZodDefault) {
      const innerType = value._def.innerType;
      if (innerType instanceof z.ZodString) {
        return `${key}: str = "${value._def.defaultValue()}"`;
      } else {
        throw new Error(`Unsupported type for default field: ${innerType}`);
      }
    }

    if (value instanceof z.ZodString) {
      return `${key}: str`;
    }
    throw new Error(`Unsupported type for field: ${value}`);
  });

  const code = `
from pydantic_settings import BaseSettings 


class ${className}(BaseSettings):
    ${fields.join("\n    ")}
`;

  if (options.outputFile) {
    console.log(`Writing Pydantic settings to ${options.outputFile}`);
    writeFileSync(options.outputFile, code);
  }
  return code;
};

/**
 * 環境変数ファイルを生成する関数
 *
 * @param configs - 環境変数の設定を含むオブジェクトの配列
 * @param options - オプションオブジェクト
 * @param options.outputPath - 出力先のファイルパス（指定しない場合はコンソールに出力）
 * @param options.extraVars - 追加の環境変数を含むオブジェクト
 * @return 生成された環境変数ファイルの内容
 */
export const generateEnvFile = (
  configs: Record<string, unknown>[],
  options: {
    outputPath?: string;
    extraVars?: Record<string, string>;
  },
): string => {
  const { outputPath } = options;
  const sections: string[] = [];

  for (const config of configs) {
    for (const [key, value] of Object.entries(config)) {
      const sectionContent = `${key}='${value}'`;
      sections.push(sectionContent);
    }
  }
  for (const [key, value] of Object.entries(options.extraVars || {})) {
    const sectionContent = `${key}='${value}'`;
    sections.push(sectionContent);
  }

  const fileContent = sections.join("\n");
  if (outputPath) {
    writeFileSync(outputPath, fileContent);
  }
  return fileContent;
};
