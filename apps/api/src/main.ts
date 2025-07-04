import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { registerUserAuthInfo } from "@repo/basic-auth";
import { createLogger } from "@repo/shared";
import { z } from "zod";
import { createApp } from "./app.js";

import { createLocalEnvDependencies, createProdDependencies } from "./config.js";

const logger = createLogger("main");

export const apiConfigSchema = z.object({
  azureSpeechApiKey: z.string().min(1),
  azureSpeechRegion: z.string().optional().default("japaneast"),
  port: z.coerce.number().optional().default(3000),
});

export const parseConfigFromEnv = async () => {
  const apiConfig = apiConfigSchema.parse({
    azureSpeechApiKey: process.env.AZURE_SPEECH_API_KEY || "",
    azureSpeechRegion: process.env.AZURE_SPEECH_REGION,
    port: process.env.PORT,
  });
  return apiConfig;
};

const main = async () => {
  const { resolveAll } = await (async () => {
    if (process.env.NODE_ENV === "development") {
      const dotenv = await import("dotenv");
      dotenv.config({ path: ".env.local" });
      return createLocalEnvDependencies();
    }
    return createProdDependencies({
      ssmParameterName: process.env.SSM_PARAMETER_NAME || "not-set",
    });
  })();

  const registry = await resolveAll();

  if (process.env.NODE_ENV === "development") {
    try {
      await registerUserAuthInfo({
        input: {
          userId: "pksha",
          username: "pksha",
          password: "pksha1234",
        },
        ...registry,
      });
    } catch {
      logger.warn("User 'pksha' already exists or registration failed.");
    }
  }

  const apiConfig = await parseConfigFromEnv();

  const app = await createApp(registry, {
    apiKey: apiConfig.azureSpeechApiKey,
    region: apiConfig.azureSpeechRegion,
  });
  serve(
    {
      fetch: app.fetch,
      port: apiConfig.port,
    },
    () => {
      logger.info(`Server is running on port ${apiConfig.port}`);
    },
  );
};

main();
