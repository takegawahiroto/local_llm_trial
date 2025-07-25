import fs from "node:fs/promises";

import { serveStatic } from "@hono/node-server/serve-static";
import { zValidator } from "@hono/zod-validator";
import {
  type BasicAuthVariables,
  basicAuthMiddleware,
  basicAuthUserIdKey,
} from "@pkshatechnology/ags-swe-basic-auth/hono";
import { createLogger } from "@pkshatechnology/ags-swe-shared";
import type { CoreDeps } from "@repo/core";
import { getUser, search, searchInputSchema, UpsertUserInputSchema, upsertUser } from "@repo/core";
import { Hono } from "hono";
import { except } from "hono/combine";
import { HTTPException } from "hono/http-exception";
import { logger as loggerMiddleware } from "hono/logger";
import { type RequestIdVariables, requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";

const logger = createLogger("api");

export const createHonoApp = (deps: CoreDeps) => {
  const app = new Hono<{ Variables: BasicAuthVariables & RequestIdVariables }>();

  // APIクライアントに見せる必要のない、ミドルウェアやヘルスチェック
  setupBaseRouteAndMiddlewares(app, deps);

  return (
    app
      // user API
      .get("/api/user", async (c) => {
        const userId = c.get(basicAuthUserIdKey);
        const user = await getUser({
          input: { userId },
          ...deps,
        });
        return c.json(user);
      })
      .post(
        "/api/user",
        zValidator("json", UpsertUserInputSchema.omit({ id: true })),
        async (c) => {
          const userId = c.get(basicAuthUserIdKey);
          const input = c.req.valid("json");
          const id = await upsertUser({
            input: { ...input, id: userId },
            ...deps,
          });
          return c.json({ id, message: "User updated successfully" });
        },
      )
      // search API
      .post("/api/search", zValidator("json", searchInputSchema), async (c) => {
        const input = c.req.valid("json");
        const result = await search({
          input,
          ...deps,
        });
        return c.json(result);
      })

      // フロントエンドの静的ファイルルーティング, 最後のルートとして設定が必要
      .get(
        "/*",
        serveStatic({
          root: "./dist/front",
          onNotFound: async (_path, c) => {
            // SPAで仮想パスルーティングしている状態でリロードしてもindex.htmlを返すための設定
            const indexHtml = await fs.readFile("./dist/front/index.html", "utf-8");
            c.res = new Response(indexHtml, {
              headers: { "Content-Type": "text/html" },
            });
          },
        }),
      )
  );
};

const setupBaseRouteAndMiddlewares = <V extends RequestIdVariables>(
  app: Hono<{ Variables: V }>,
  deps: CoreDeps,
) => {
  // 基本的なセキュリティ関連のヘッダを設定
  app.use(secureHeaders());

  // リクエストIDをcontextに付与
  app.use(requestId());

  // /health 以外の全てのルートに対して、Basic認証を適用
  app.use("*", except("/health", basicAuthMiddleware({ authService: deps.authService })));

  // 非同期エラーを起こしてもサーバが落ちないようにするためのミドルウェア
  app.use(async (_c, next) => {
    try {
      await next();
    } catch (err) {
      logger.error("Unhandled error in Hono app", { error: err });
      throw err;
    }
  });

  // ログ出力: /health 以外のリクエストに対してアクセスログを出力する
  app.use(
    "*",
    except(
      "/health",
      loggerMiddleware((x) => {
        logger.info(x);
      }),
    ),
  );

  // エラーハンドリング
  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      return err.getResponse();
    }
    logger.error("Error in Hono app", err);
    return c.json({ message: "Internal Server Error" }, 500);
  });

  // ヘルスチェックエンドポイント
  app.get("/health", (c) => {
    return c.json({ status: "ok" });
  });
};

export type HonoApp = ReturnType<typeof createHonoApp>;
