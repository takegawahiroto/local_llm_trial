import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type App } from "../../src/app.js";
import { cleanupTestEnvironment, getTestEnvironment } from "./setup/global-setup.js";
import { getAuthenticatedClient, testData } from "./setup/test-setup.js";

describe("Document API Integration Tests", () => {
  let testApp: App;

  beforeAll(async () => {
    const env = await getTestEnvironment();
    testApp = env.testApp;
  });

  afterAll(async () => {
    await cleanupTestEnvironment();
  });

  describe("Document API", () => {
    it("解析済みドキュメントを取得できる", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api.documents[":document_id"].$get({
        param: {
          document_id: testData.documentId,
        },
      });

      expect(response.status).toBe(200);

      if (response.ok) {
        const data = await response.json();
        expect(data.id).toBe(testData.documentId);
        expect(data.title).toBe("Real Data Test Document");
        // 解析状況を確認（analysisStatusの実際のフィールド名を確認）
        console.log("Document data:", JSON.stringify(data, null, 2));
      }
    });

    it("実画像ファイルを取得できる", async () => {
      const imageFilename = "document_2025-07-04T01-00-01-849Z/1.jpg";
      console.log(
        `🔍 Requesting image: /api/documents/${testData.documentId}/images/${imageFilename}`,
      );

      const client = await getAuthenticatedClient(testApp);
      const response = await client.api.documents[":document_id"].images[":filename{.+}"].$get({
        param: {
          document_id: testData.documentId,
          filename: imageFilename,
        },
      });

      if (response.status !== 200) {
        console.log("Image fetch failed. Status:", response.status);
        const errorData = await response.text();
        console.log("Error response:", errorData);
      }

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("image/");
    });

    it("存在しないドキュメントIDでエラーが返る", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api.documents[":document_id"].$get({
        param: {
          document_id: "non-existent-document-id",
        },
      });

      expect(response.status).toBe(404);

      if (response.status === 404) {
        const data = await response.json();
        expect(data).toHaveProperty("error", "Document not found");
      }
    });

    it("存在しない画像パスでエラーが返る", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api.documents[":document_id"].images[":filename{.+}"].$get({
        param: {
          document_id: testData.documentId,
          filename: "non-existent-image.jpg",
        },
      });

      expect(response.status).toBe(404);
    });
  });

  describe("Page Selection", () => {
    it("ページ選択可能一覧を取得できる", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api["select-page"][":document_id"].$get({
        param: {
          document_id: testData.documentId,
        },
      });

      expect(response.status).toBe(200);

      if (response.ok) {
        const data = await response.json();
        expect(data).toHaveProperty("pages");
        expect(Array.isArray(data.pages)).toBe(true);
      }
    });

    it("有効なページ番号でページ選択ができる", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api["select-page"][":document_id"].$post({
        param: {
          document_id: testData.documentId,
        },
        json: {
          pageNumber: 1,
        },
      });

      expect(response.status).toBe(200);

      if (response.ok) {
        const data = await response.json();
        expect(data).toHaveProperty("success", true);
      }
    });

    it("無効なページ番号でエラーが返る", async () => {
      const client = await getAuthenticatedClient(testApp);
      const response = await client.api["select-page"][":document_id"].$post({
        param: {
          document_id: testData.documentId,
        },
        json: {
          pageNumber: 0, // 無効なページ番号（通常1から始まる）
        },
      });

      // 実際のレスポンスを確認
      console.log("Page selection response status:", response.status);
      if (!response.ok) {
        const errorData = await response.json();
        console.log("Page selection error:", errorData);
      }
      expect([400, 422].includes(response.status)).toBe(true);
    });
  });
});