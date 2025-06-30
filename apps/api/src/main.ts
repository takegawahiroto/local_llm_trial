import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { createLogger } from "@repo/shared";
import { createApp } from "./app.js";
import { createDependencies } from "./config.js";
import { localEnvConfig, onAwsConfig } from "@repo/core/config";

const logger = createLogger("main");

const main = async () => {
  const config = await (() => {
    if (process.env.NODE_END === "development") {
      process.env.AWS_ACCESS_KEY_ID = "dummy";
      process.env.AWS_SECRET_ACCESS_KEY = "dummy";
      return localEnvConfig();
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
  };

  if (process.env.NODE_ENV === "development") {
    try {
      await useCases.basicAuthUseCase.registerUserAuthInfo("pksha", "pksha", "pksha1234");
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
