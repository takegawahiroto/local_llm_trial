import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { createLogger } from "@pkshatechnology/onion-shared";
import { deps } from "@pkshatechnology/toyota-kt-core";
import { createApp } from "./app";
import { env } from "./config";
import { createDIContainer } from "./di";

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

        logger.warn("Failed to create test users: " + String(error));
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
      logger.info("Server is running on port " + env.PORT);
    },
  );
};

main();
