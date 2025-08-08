import { z } from "zod";
import { pythonApiEnvSchema } from "../packages/python-api/config-schema";
import { coreConfigSchema } from "../packages/core/src/config";
import { apiEnvSchema } from "../packages/api/src/config";

import { generateEnvFile } from "@pkshatechnology/ags-swe-shared";

import { join } from "node:path";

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

export const generate = () => {
  const outPath = (file: string) => join(import.meta.dirname, "..", file);
  generateEnvFile(createEnvs(localUrls, pgLite), { outputPath: outPath(".env.gen") });
}

if ((import.meta as unknown as { main: boolean }).main) {
  generate();
}
