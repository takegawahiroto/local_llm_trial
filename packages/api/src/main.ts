import { serve } from "@hono/node-server";
import { createLogger } from "@pkshatechnology/ags-swe-shared";
import type { CoreDeps } from "@repo/core";
import { createHonoApp } from "./app.js";
import { createApiDeps } from "./config.js";

const logger = createLogger("api");

// basic認証ユーザの追加などがDBに対して必要な場合はここに記述
const setupLocalEnv = async (_deps: CoreDeps) => {
  // _deps.authService.register("admin-user-id", "admin", "admin");
};

const main = async () => {
  const isDev = process.env.NODE_ENV === "development";
  const deps = await createApiDeps(isDev);

  if (isDev) {
    await setupLocalEnv(deps);
  }

  logger.info("Loaded API dependencies", {
    port: deps.apiConfig.PORT,
    ...deps.coreConfig,
  });

  const app = createHonoApp(deps);

  serve(
    {
      fetch: app.fetch,
      port: deps.apiConfig.PORT,
    },
    () => {
      logger.info(`Server is running on port ${deps.apiConfig.PORT}`);
    },
  );
};

if ((import.meta as unknown as { main: boolean }).main) {
  main().catch((error) => {
    console.error("Error starting the server:", error);
    process.exit(1);
  });
}
