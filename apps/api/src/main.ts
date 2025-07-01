import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { localEnvConfig, onAwsConfig } from "@repo/core/config";
import { createLogger } from "@repo/shared";
import { createApp } from "./app.js";
import { createDependencies } from "./config.js";

const logger = createLogger("main");

const main = async () => {
  const config = await (async () => {
    if (process.env.NODE_ENV === "development") {
      const dotenv = await import("dotenv");
      dotenv.config({ path: ".env.local" });
      return localEnvConfig({
        azureOpenAiApiKey: process.env.AZURE_OPENAI_API_KEY || "",
      });
    }
    return onAwsConfig();
  })();

  const { container, deps, apiConfig } = await createDependencies(config);

  // Resolve use cases from container
  const useCases = {
    chatWithAIUseCase: await container.resolve(deps.chatWithAIUseCase),
    chatSessionUseCase: await container.resolve(deps.chatSessionUseCase),
    documentManagementUseCase: await container.resolve(deps.documentManagementUseCase),
    documentUploadUseCase: await container.resolve(deps.documentUploadUseCase),
    basicAuthUseCase: await container.resolve(deps.basicAuthUseCase),
    userProfileUseCase: await container.resolve(deps.userProfileUseCase),
  };

  if (process.env.NODE_ENV === "development") {
    try {
      await useCases.basicAuthUseCase.registerUserAuthInfo({
        userId: "pksha",
        username: "pksha",
        password: "pksha1234",
      });
    } catch (error) {
      console.warn("Failed to register user auth info:", error);
    }
  }

  const app = await createApp(useCases, {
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
