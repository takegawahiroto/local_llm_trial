import { coreConfigSchema, createCoreDeps } from "@repo/core";
import { z } from "zod";

// 通常の環境変数として渡せる値のスキーマ
export const apiEnvSchema = z.object({
  PORT: z.coerce.number().default(3000),
  CORE_CONFIG: z.string(),
});

// シークレットとして渡す必要がある値のスキーマ: CDKで設定する時に必要
export const apiSecretSchema = z.object({});

export const createApiDeps = async (isDev?: boolean) => {
  if (isDev && !process.env.CORE_CONFIG) {
    const coreConfig = coreConfigSchema.parse({
      algoApiEndpoint: "http://localhost:8000",
      db: {
        type: "pglite",
      },
      s3EndpointUrl: "http://localhost:4566",
    } satisfies z.input<typeof coreConfigSchema>);
    process.env.CORE_CONFIG = JSON.stringify(coreConfig);
  }

  const env = apiEnvSchema.parse(process.env);
  const _secrets = apiSecretSchema.parse(process.env);

  const coreConfig = coreConfigSchema.parse(JSON.parse(env.CORE_CONFIG));
  const coreDeps = await createCoreDeps(coreConfig, {});

  return {
    ...coreDeps,
    apiConfig: env,
  };
};
