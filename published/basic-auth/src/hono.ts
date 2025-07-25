import { basicAuth } from "hono/basic-auth";
import type { BasicAuthService } from "./service.js";
import type { AuthResult } from "./types.js";

/** Basic認証結果のユーザーIDを取得するためのキー */
export const basicAuthUserIdKey = "x-basic-auth-user-id";

/** Basic認証結果のユーザー名を取得するためのキー */
export const basicAuthUserNameKey = "x-basic-auth-user-name";

/** Honoインスタンスに適用するVariable型 */
export type BasicAuthVariables = {
  [basicAuthUserIdKey]: string;
  [basicAuthUserNameKey]: string;
};

/** DBに保存されている認証情報でBasic認証を行うためのミドルウェア
 * 認証後は、リクエストコンテキストにユーザーIDとユーザー名を設定します。
 *
 * @example
 * ```typescript
 * import { basicAuthMiddleware, type BasicAuthVariables } from "@pkshatechnology/ags-swe-onion-basic-auth";
 *
 * const app = new Hono<{Variables: Variables & BasicAuthVariables}>();
 * app.use("*", basicAuthMiddleware({ ... }));
 */
export const basicAuthMiddleware = (args: {
  realm?: string;
  authService: BasicAuthService | ((username: string, password: string) => Promise<AuthResult>);
}) => {
  const authenticate =
    typeof args.authService === "function"
      ? args.authService
      : args.authService.authenticate.bind(args.authService);

  return basicAuth({
    realm: args.realm,
    verifyUser: async (username, password, c) => {
      const r = await authenticate(username, password);
      if (r.isAuthenticated) {
        c.set(basicAuthUserIdKey, r.userId);
        c.set(basicAuthUserNameKey, r.username);
      }
      return r.isAuthenticated;
    },
  });
};
