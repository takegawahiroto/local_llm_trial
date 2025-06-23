import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { deps } from "@repo/core";
import { createLogger } from "@repo/shared";
import { createApp } from "./app.js";
import { env } from "./config.js";
import { createDIContainer } from "./di.js";

const logger = createLogger("main");

const main = async () => {
  const container = await createDIContainer();

  // Set up test users if TEST_USER_SETUP is enabled
  if (env.TEST_USER_SETUP === "true") {
    try {
      const basicAuthUseCase = await container.resolve(deps.BasicAuthUseCase);

      // Create test user
      await basicAuthUseCase.registerUserAuthInfo("test-user-id", "test-user", "test-password");
      logger.info("Test user 'test-user' created successfully");

      // Create additional test users
      await basicAuthUseCase.registerUserAuthInfo("admin-user-id", "admin", "admin-password");
      logger.info("Test user 'admin' created successfully");
    } catch (error) {
      if (error instanceof Error && error.message.includes("already exists")) {
        logger.info("Test users already exist, skipping creation");

        logger.warn(`Failed to create test users: ${String(error)}`);
      }
    }
  }

  const app = await createApp(container, {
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
