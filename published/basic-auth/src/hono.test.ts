import { Hono } from "hono";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  type BasicAuthVariables,
  basicAuthMiddleware,
  basicAuthUserIdKey,
  basicAuthUserNameKey,
} from "./hono.js";
import type { BasicAuthService } from "./service.js";

describe("basicAuthMiddleware", () => {
  let mockAuthService: { authenticate: ReturnType<typeof vi.fn> };
  let app: Hono<{ Variables: BasicAuthVariables }>;

  const mockServieAsBasicAuthService = () => mockAuthService as unknown as BasicAuthService;

  beforeEach(() => {
    mockAuthService = {
      authenticate: vi.fn(),
    };
    app = new Hono<{ Variables: BasicAuthVariables }>();
  });

  describe("認証成功時", () => {
    test("認証が成功した場合、リクエストが通る", async () => {
      vi.mocked(mockAuthService.authenticate).mockResolvedValue({
        isAuthenticated: true,
        userId: "user-123",
        username: "testuser",
      });

      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));
      app.get("/test", (c) => {
        return c.json({
          userId: c.get(basicAuthUserIdKey),
          username: c.get(basicAuthUserNameKey),
        });
      });

      const credentials = btoa("testuser:testpass");
      const res = await app.request("/test", {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        userId: "user-123",
        username: "testuser",
      });
      expect(mockAuthService.authenticate).toHaveBeenCalledWith("testuser", "testpass");
    });

    test("カスタムrealmが設定される", async () => {
      vi.mocked(mockAuthService.authenticate).mockResolvedValue({
        isAuthenticated: true,
        userId: "user-123",
        username: "testuser",
      });

      app.use(
        "*",
        basicAuthMiddleware({
          authService: mockServieAsBasicAuthService(),
          realm: "Custom Realm",
        }),
      );
      app.get("/test", (c) => c.text("OK"));

      const credentials = btoa("testuser:testpass");
      const res = await app.request("/test", {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      });

      expect(res.status).toBe(200);
    });
  });

  describe("認証失敗時", () => {
    test("認証が失敗した場合、401エラーが返る", async () => {
      vi.mocked(mockAuthService.authenticate).mockResolvedValue({
        isAuthenticated: false,
      });

      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));
      app.get("/test", (c) => c.text("Should not reach here"));

      const credentials = btoa("testuser:wrongpass");
      const res = await app.request("/test", {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      });

      expect(res.status).toBe(401);
      expect(mockAuthService.authenticate).toHaveBeenCalledWith("testuser", "wrongpass");
    });

    test("Authorizationヘッダーがない場合、401エラーが返る", async () => {
      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));
      app.get("/test", (c) => c.text("Should not reach here"));

      const res = await app.request("/test");

      expect(res.status).toBe(401);
      expect(res.headers.get("WWW-Authenticate")).toContain("Basic");
      expect(mockAuthService.authenticate).not.toHaveBeenCalled();
    });

    test("不正なBasic認証形式の場合、401エラーが返る", async () => {
      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));
      app.get("/test", (c) => c.text("Should not reach here"));

      const res = await app.request("/test", {
        headers: {
          Authorization: "Basic invalid-format",
        },
      });

      expect(res.status).toBe(401);
      expect(mockAuthService.authenticate).not.toHaveBeenCalled();
    });
  });

  describe("変数の設定", () => {
    test("認証成功時にユーザーIDとユーザー名が正しく設定される", async () => {
      vi.mocked(mockAuthService.authenticate).mockResolvedValue({
        isAuthenticated: true,
        userId: "user-456",
        username: "anotheruser",
      });

      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));
      app.get("/profile", (c) => {
        const userId = c.get(basicAuthUserIdKey);
        const username = c.get(basicAuthUserNameKey);
        return c.json({ userId, username });
      });

      const credentials = btoa("anotheruser:password");
      const res = await app.request("/profile", {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        userId: "user-456",
        username: "anotheruser",
      });
    });

    test("認証失敗時は変数が設定されない", async () => {
      vi.mocked(mockAuthService.authenticate).mockResolvedValue({
        isAuthenticated: false,
      });

      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));

      // 認証失敗時は401が返るので、この部分には到達しない
      app.get("/test", (c) => {
        const userId = c.get(basicAuthUserIdKey);
        const username = c.get(basicAuthUserNameKey);
        return c.json({ userId, username });
      });

      const credentials = btoa("user:wrongpass");
      const res = await app.request("/test", {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      });

      expect(res.status).toBe(401);
    });
  });

  describe("エラーハンドリング", () => {
    test("ユースケースで例外が発生した場合、500エラーが返る", async () => {
      vi.mocked(mockAuthService.authenticate).mockRejectedValue(new Error("Database error"));

      app.use("*", basicAuthMiddleware({ authService: mockServieAsBasicAuthService() }));
      app.get("/test", (c) => c.text("Should not reach here"));

      const credentials = btoa("testuser:testpass");
      const res = await app.request("/test", {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      });

      expect(res.status).toBe(500);
      expect(mockAuthService.authenticate).toHaveBeenCalledWith("testuser", "testpass");
    });
  });

  describe("定数の確認", () => {
    test("基本認証用のキーが正しく定義されている", () => {
      expect(basicAuthUserIdKey).toBe("x-basic-auth-user-id");
      expect(basicAuthUserNameKey).toBe("x-basic-auth-user-name");
    });
  });
});
