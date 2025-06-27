import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { createLogger } from "@repo/shared";
import { createApp } from "./app.js";
import { createDependencies, env } from "./config.js";

const logger = createLogger("main");

const main = async () => {
  const useCases = await createDependencies({});

  if (process.env.NODE_ENV === "development") {
    try {
      await useCases.basicAuthUseCase.registerUserAuthInfo("pksha", "pksha", "pksha1234");
    } catch (error) {
      console.warn("Failed to register user auth info:", error);
    }
  }

  const app = await createApp(useCases, {
    apiKey: env.AZURE_SPEECH_API_KEY,
    region: env.AZURE_SPEECH_REGION,
  });
  serve(
    {
      fetch: app.fetch,
      port: env.PORT,
    },
    () => {
      logger.info(`Server is running on port ${env.PORT}`);
    },
  );
};

main();
