import { z } from "zod";
import { pythonApiEnvSchema } from "../packages/python-api/config-schema";
import { coreConfigSchema } from "../packages/core/src/config";
import { apiEnvSchema } from "../packages/api/src/config";

import { join } from "node:path";
import { writeFileSync } from "node:fs";

// Dockerとローカル環境のURL切り替え用
type Urls = {
  localstack: string;
  api: string;
  pythonApi: string;
}

const localUrls: Urls = {
  localstack: "http://localhost:4566",
  api: "http://localhost:3000",
  pythonApi: "http://localhost:8000",
}

// PgLiteと結合テスト用PostgreSQLの切り替え設定
type DBConfig = z.infer<typeof coreConfigSchema>["db"];
const pgLite: DBConfig = {
  type: "pglite",
  dataDir: join(import.meta.dirname, "..", "db"),
}


const createEnvs = (urls: Urls, db: DBConfig) => {

  const coreConfig = coreConfigSchema.parse({
    db,
    s3EndpointUrl: urls.localstack,
    algoApiEndpoint: urls.pythonApi + "/rpc",
  } satisfies z.input<typeof coreConfigSchema>);

  const apiEnv = apiEnvSchema.parse({
    PORT: 3000,
    CORE_CONFIG: JSON.stringify(coreConfig),
  } satisfies z.input<typeof apiEnvSchema>);


  const pythonApiEnv = pythonApiEnvSchema.parse({
    S3_ENDPOINT_URL: urls.localstack,
  } satisfies z.input<typeof pythonApiEnvSchema>);

  const devEnvVars = {
    LOG_FORMAT: "dev",
    NODE_ENV: "development",
    ENVIRONMENT: "development",
  };

  // secrets として渡す環境変数 は mise.local.toml で設定する

  return [
    pythonApiEnv,
    apiEnv,
    devEnvVars,
  ] satisfies Record<string, unknown>[];
}

/**
 * 環境変数ファイルを生成する関数
 *
 * @param configs - 環境変数の設定を含むオブジェクトの配列
 * @param options - オプションオブジェクト
 * @param options.outputPath - 出力先のファイルパス（指定しない場合はコンソールに出力）
 * @return 生成された環境変数ファイルの内容
 */
const generateEnvFile = (
  configs: Record<string, unknown>[],
  options: { outputPath?: string; },
): string => {
  const { outputPath } = options;
  const envMap = new Map<string, string>();
  const sections: string[] = [];

  const addToMap = (key: string, value: unknown) => {
    if (value === undefined || value === null) {
      console.warn(`Skipping environment variable '${key}' with undefined or null value.`);
      return;
    }

    if (envMap.has(key) && envMap.get(key) !== value) {
      throw new Error(`Duplicate environment variable key found: ${key}. Values are different: '${envMap.get(key)}' and '${value}'.`);
    }
    envMap.set(key, value as string);
  }

  for (const config of configs) {
    for (const [key, value] of Object.entries(config)) {
      addToMap(key, value);
    }
  }
  for (const [key, value] of envMap.entries()) {
    sections.push(`${key}=${value}`);
  }

  const fileContent = sections.join("\n");
  if (outputPath) {
    writeFileSync(outputPath, fileContent);
  }
  return fileContent;
};

if ((import.meta as unknown as { main: boolean }).main) {
  generateEnvFile(createEnvs(localUrls, pgLite), {
    outputPath: join(import.meta.dirname, "..", ".env.gen")
  });
}
