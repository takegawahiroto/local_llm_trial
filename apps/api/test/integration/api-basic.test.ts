import { testClient } from "hono/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type App } from "../../src/app.js";
import { cleanupTestEnvironment, getTestEnvironment } from "./setup/global-setup.js";
import { authHeader, getAuthenticatedClient } from "./setup/test-setup.js";

describe("API Basic Integration Tests", () => {
  let testApp: App;

  beforeAll(async () => {
    const env = await getTestEnvironment();
    testApp = env.testApp;
  });

  afterAll(async () => {
    await cleanupTestEnvironment();
  });

  describe("Health Check", () => {
    it("ヘルスチェックのステータスを返す", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.health.$get();
      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data).toEqual({ status: "ok" });
    });
  });

  describe("Authentication Tests", () => {
    it("認証なしのリクエストを拒否する", async () => {
      const response = await testClient(testApp).api.documents.$get();
      expect(response.status).toBe(401);
    });

    it("無効な認証でリクエストを拒否する", async () => {
      const response = await testClient(testApp).api.documents.$get(
        {},
        {
          headers: {
            Authorization: "Basic aW52YWxpZDppbnZhbGlk", // invalid:invalid
          },
        },
      );
      expect(response.status).toBe(401);
    });
  });

  describe("Speech Token API", () => {
    it("認証が必要である", async () => {
      const response = await testClient(testApp).api["speach-token"].$get();
      expect(response.status).toBe(401);
    });
  });

  describe("File Upload Validation", () => {
    it("認証付きでファイルアップロード要件を検証する", async () => {
      const formData = new FormData();
      // Missing required fields

      const client = await getAuthenticatedClient(testApp);
      const response = await client.api.documents.upload.$post({
        form: formData,
      });

      expect(response.status).toBe(400);
      const data = await response.json();
      expect(data).toHaveProperty("error", "Missing required fields");
    });
  });

  describe("CORS", () => {
    it("APIエンドポイントでCORSヘッダーを含める", async () => {
      const response = await testClient(testApp).api.documents.$get(
        {},
        {
          headers: {
            Origin: "http://localhost:3001",
            "Access-Control-Request-Method": "GET",
          },
        },
      );

      expect(response.headers.get("access-control-allow-origin")).toBeTruthy();
    });
  });

  describe("Error Handling", () => {
    it("認証付きで不正な形式のJSONを処理する", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api.chat["correct-transcription"].$post({
        json: {} as {
          message: string;
          context: { lastMessages: string[]; documentContent: string };
        }, // Invalid structure
      });

      expect(response.status).toBe(400);
    });
  });
});