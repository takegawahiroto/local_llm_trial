import { type coreConfigSchema, registerCoreDependencies } from "@repo/core";
import { DIContainer } from "@repo/shared";
import { z } from "zod";

export const apiConfigSchema = z.object({
  azureSpeechApiKey: z.string().min(1),
  azureSpeechRegion: z.string().optional().default("japaneast"),
  port: z.coerce.number().optional().default(3000),
});

export const createDependencies = async (config: z.infer<typeof coreConfigSchema>) => {
  const container = new DIContainer();

  const apiConfig = apiConfigSchema.parse({
    azureSpeechApiKey: process.env.AZURE_SPEECH_API_KEY || "",
    azureSpeechRegion: process.env.AZURE_SPEECH_REGION,
    port: process.env.PORT,
  });

  const deps = registerCoreDependencies(container, config);

  return {
    container,
    apiConfig,
    deps: {
      ...deps,
    },
  };
};
