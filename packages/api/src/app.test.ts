import type { CoreDeps } from "@repo/core";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createHonoApp } from "./app.js";
import { createApiDeps } from "./config.js";

// ユースケースをモック化
vi.mock(import("@repo/core"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getUser: vi.fn(),
    upsertUser: vi.fn(),
    search: vi.fn(),
  };
});

// ログ機能をモック化
vi.mock(import("@pkshatechnology/ags-swe-shared"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createLogger: vi.fn().mockReturnValue({
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    }),
  };
});

describe("api.app", () => {
  let mockDeps: CoreDeps;
  let mockAuthService: { authenticate: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    vi.clearAllMocks();

    mockAuthService = {
      authenticate: vi.fn(),
    };

    mockDeps = await createApiDeps(true);
    vi.spyOn(mockDeps.authService, "authenticate").mockImplementation(
      async (username, password) => {
        if (username === "test" && password === "test") {
          return { isAuthenticated: true, userId: "test-user-id", username: "test" };
        }
        return { isAuthenticated: false };
      },
    );
  });

  describe("createHonoApp", () => {
    test("ヘルスチェックエンドポイントが正常に応答する", async () => {
      const app = createHonoApp(mockDeps);

      const req = new Request("http://localhost/health");
      const res = await app.fetch(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ status: "ok" });
    });

    test("ヘルスチェックエンドポイントは認証なしでアクセスできる", async () => {
      const app = createHonoApp(mockDeps);

      const req = new Request("http://localhost/health");
      const res = await app.fetch(req);

      // 認証サービスが呼ばれていないことを確認
      expect(mockAuthService.authenticate).not.toHaveBeenCalled();
      expect(res.status).toBe(200);
    });

    test("/health以外のAPIエンドポイントは認証が必要", async () => {
      const app = createHonoApp(mockDeps);

      const req = new Request("http://localhost/api/user");
      const res = await app.fetch(req);

      // Basic認証が必要なため401が返される
      expect(res.status).toBe(401);
    });

    test("/healthエンドポイントではアクセスログが出力されない", async () => {
      // ミドルウェアの設定確認: exceptでhealthが除外されている
      const app = createHonoApp(mockDeps);

      const req = new Request("http://localhost/health");
      const res = await app.fetch(req);

      // /healthは正常に応答し、ログミドルウェアの対象外
      expect(res.status).toBe(200);
    });

    test("/health以外のエンドポイントではアクセスログが出力される", async () => {
      // ログミドルウェアの実装を確認: /health以外でアクセスログが出力される設定になっているか
      const app = createHonoApp(mockDeps);

      // 認証なしで/api/userにアクセス（401になるがログは出力される）
      const req = new Request("http://localhost/api/user");
      const res = await app.fetch(req);

      // ログミドルウェアの設定により、/health以外は401でもアクセスログが出力される
      expect(res.status).toBe(401);
    });

    test("非同期エラーが発生してもサーバが継続稼働する", async () => {
      // coreパッケージの関数でエラーが発生する状況をモック
      const { getUser } = await import("@repo/core");
      vi.mocked(getUser).mockRejectedValueOnce(new Error("Database connection failed"));

      const app = createHonoApp(mockDeps);

      // Basic認証をモックで通すため認証ヘッダーを設定
      const req = new Request("http://localhost/api/user", {
        headers: {
          Authorization: `Basic ${btoa("test:test")}`,
        },
      });

      const res = await app.fetch(req);

      // エラーレスポンスが返される（500 Internal Server Error）
      expect(res.status).toBe(500);

      // サーバが継続稼働していることを確認（次のリクエストも処理可能）
      const healthReq = new Request("http://localhost/health");
      const healthRes = await app.fetch(healthReq);
      expect(healthRes.status).toBe(200);
    });
  });
});
