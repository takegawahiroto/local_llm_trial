import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { createLogger } from "@repo/shared";
import { createApp } from "./app.js";
import { env } from "./config.js";
import { createDependencies } from "./di.js";

const logger = createLogger("main");

const main = async () => {
  const useCases = await createDependencies({});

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
