import "source-map-support/register.js";

import { serve } from "@hono/node-server";
import { registerUserAuthInfo } from "@repo/basic-auth";
import { createLogger, DIContainer } from "@repo/shared";
import { createApp } from "./app.js";

import { loadConfig, overrideLocalEnvDependencies, registerProdDependencies } from "./config.js";

const logger = createLogger("main");

const main = async () => {
  const isDev = process.env.NODE_ENV === "development";
  const container = new DIContainer();
  const config = await loadConfig(isDev ? "env" : "ssm", process.env.SSM_ENDPOINT);
  const deps = registerProdDependencies(container, config);
  if (isDev) {
    overrideLocalEnvDependencies(container, deps);
  }

  const registry = await container.resolveAll(deps);

  if (isDev) {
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

main();
