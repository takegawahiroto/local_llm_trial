import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { createLogger, DIContainer } from "@repo/shared";
import { createApp } from "./app.js";

import { loadApiConfig, overrideApiLocalDependencies, registerApiDependencies } from "./config.js";
import { setupLocalstack } from "./setup-localstack.js";

const logger = createLogger("main");

const main = async () => {
  const isDev = process.env.NODE_ENV === "development";
  const container = new DIContainer();
  const config = await loadApiConfig(isDev);
  const deps = registerApiDependencies(container, config);
  if (isDev) {
    overrideApiLocalDependencies(container, deps);
  }

  const registry = await container.resolveAll(deps);

  if (isDev) {
    await setupLocalstack(registry);
  }

  const app = await createApp(registry);
  serve(
    {
      fetch: app.fetch,
      port: registry.apiConfig.port,
    },
    () => {
      logger.info(`Server is running on port ${registry.apiConfig.port}`);
    },
  );
};

if ((import.meta as unknown as { main: boolean }).main) {
  main().catch((error) => {
    logger.error("Error starting the server:", error);
    process.exit(1);
  });
}
