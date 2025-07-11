import {
  coreConfigSchema,
  coreEnvSchema,
  overrideCoreLocalDependencies,
  registerCoreDependencies,
} from "@repo/core";
import type { DIContainer, ResolvedDependencies } from "@repo/shared";
import { loadConfig, refEnv } from "@repo/shared/config";
import { z } from "zod";

export type ApiDependencies = ResolvedDependencies<ReturnType<typeof registerApiDependencies>>;

export const apiConfigSchema = coreConfigSchema.extend({
  azureSpeechApiKey: refEnv("AZURE_SPEECH_API_KEY"),
  azureSpeechRegion: z.string().optional().default("japaneast"),
  port: z.coerce.number().optional().default(3000),
});

// for CDK
export const apiEnvSchema = coreEnvSchema.extend({
  AZURE_SPEECH_API_KEY: z.string(),
});

/**
 * APIで利用する依存関係を登録する
 *
 * @param container - DIコンテナ
 * @param config - APIの設定
 * @return 登録された依存トークン
 */
export const registerApiDependencies = (
  container: DIContainer,
  config: z.infer<typeof apiConfigSchema>,
) => {
  const parsedConfig = apiConfigSchema.parse(config);
  const deps = registerCoreDependencies(container, parsedConfig);
  const apiConfig = container.registerConst("ApiConfig", parsedConfig);
  return {
    ...deps,
    apiConfig,
  };
};

/**
 * API依存関係をローカル開発用に上書きする
 *
 * @param container - DIコンテナ
 * @param coreTokens - Coreの依存トークン
 * @return 上書きされた依存トークン
 */
export const overrideApiLocalDependencies = (
  container: DIContainer,
  coreTokens: ReturnType<typeof registerCoreDependencies>,
) => {
  return overrideCoreLocalDependencies(container, coreTokens);
};

export const loadApiConfig = async (isDev: boolean) => {
  return await loadConfig(
    apiConfigSchema,
    isDev
      ? { type: "env", envName: "API_CONFIG" }
      : {
          type: "ssm",
          ssmParameterName: process.env.SSM_PARAMETER_NAME || "not-set",
        },
  );
};
