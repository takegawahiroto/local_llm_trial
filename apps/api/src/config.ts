import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import {
  coreConfigSchema,
  overrideLocalDevDependencies,
  registerCoreDependencies,
} from "@repo/core";
import type { DIContainer, ResolvedDependencies } from "@repo/shared";
import { z } from "zod";

export type ApiDependencies = ResolvedDependencies<ReturnType<typeof registerProdDependencies>>;

export const apiConfigSchema = coreConfigSchema.extend({
  azureSpeechApiKey: z.string().min(1),
  azureSpeechRegion: z.string().optional().default("japaneast"),
  port: z.coerce.number().optional().default(3000),
});

export const loadConfig = async (source?: "env" | "ssm", ssmEndpoint?: string) => {
  if (source === "env") {
    const configStr = process.env.API_CONFIG;
    if (!configStr) {
      throw new Error(`Environment variable API_CONFIG is not set`);
    }
    return apiConfigSchema.parse(JSON.parse(configStr));
  }
  const ssmParameterName = process.env.SSM_PARAMETER_NAME || "not-set";
  const ssmClient = new SSMClient({ endpoint: ssmEndpoint });
  const command = new GetParameterCommand({
    Name: ssmParameterName,
    WithDecryption: true,
  });
  const response = await ssmClient.send(command);
  if (!response.Parameter?.Value) {
    throw new Error(`Parameter ${ssmParameterName} not found or empty`);
  }
  const config = JSON.parse(response.Parameter?.Value);
  return apiConfigSchema.parse(config);
};

export const registerProdDependencies = (
  container: DIContainer,
  config: Partial<z.infer<typeof apiConfigSchema>>,
) => {
  const parsedConfig = apiConfigSchema.parse(config);
  const deps = registerCoreDependencies(container, parsedConfig);
  const apiConfig = container.registerConst("ApiConfig", parsedConfig);
  return {
    ...deps,
    apiConfig,
  };
};

export const overrideLocalEnvDependencies = (
  diContainer: DIContainer,
  prodDeps: ReturnType<typeof registerProdDependencies>,
) => {
  overrideLocalDevDependencies(diContainer, prodDeps);
};
