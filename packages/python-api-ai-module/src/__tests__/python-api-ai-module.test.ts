import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { APIAIModulePort } from "../python-api-ai-module.js";
import { testConfig, testUserData, testDocumentData, testSessionId } from "./test-config.js";

describe("APIAIModulePort Integration Tests", () => {
  let apiModule: APIAIModulePort;

  beforeAll(async () => {
    // テストモードでAPIAIModulePortを初期化
    apiModule = new APIAIModulePort(testConfig);
    
    // サーバーが起動するまで少し待機
    await new Promise(resolve => setTimeout(resolve, 5000));
  });

  afterAll(async () => {
    // テスト終了時にPythonプロセスをクリーンアップ
    if (apiModule) {
      await apiModule.cleanup();
    }
  });

  beforeEach(async () => {
    // 各テスト前に少し待機
    await new Promise(resolve => setTimeout(resolve, 100));
  });

  describe("Server Lifecycle", () => {
    it("should start Python server in test mode", async () => {
      // サーバーが起動していることを確認するため、ヘルスチェック的なAPIを呼び出し
      // sendMessageを使ってサーバーが応答することを確認
      const result = await apiModule.sendMessage(
        testUserData,
        testSessionId,
        "テスト用メッセージ",
        false
      );

      expect(result).toBeDefined();
      expect(result.content).toBeDefined();
      expect(typeof result.content).toBe("string");
    });
  });

  describe("sendMessage", () => {
    it("should send message and receive mock response", async () => {
      const result = await apiModule.sendMessage(
        testUserData,
        testSessionId,
        "こんにちは",
        false
      );

      expect(result).toEqual({
        content: "モックレスポンス",
        displayContent: "モック表示テキスト",
        chatFinished: false,
      });
    });

    it("should handle different user messages", async () => {
      const testMessages = [
        "質問があります",
        "要約してください", 
        "詳細を教えて"
      ];

      for (const message of testMessages) {
        const result = await apiModule.sendMessage(
          testUserData,
          `${testSessionId}-${message}`,
          message,
          false
        );

        expect(result.content).toBe("モックレスポンス");
        expect(result.displayContent).toBe("モック表示テキスト");
        expect(typeof result.chatFinished).toBe("boolean");
      }
    });

    it("should handle reload flag", async () => {
      const result = await apiModule.sendMessage(
        testUserData,
        testSessionId,
        "リロードテスト",
        true // is_reloaded = true
      );

      expect(result).toBeDefined();
      expect(result.content).toBe("モックレスポンス");
    });
  });

  describe("prepareChatSession", () => {
    it("should prepare chat session", async () => {
      await expect(
        apiModule.prepareChatSession(
          testUserData,
          testSessionId,
          testDocumentData
        )
      ).resolves.not.toThrow();
    });

    it("should check chat preparation status", async () => {
      const isReady = await apiModule.checkChatPreparationStatus(
        testUserData,
        testSessionId,
        testDocumentData
      );

      expect(typeof isReady).toBe("boolean");
      expect(isReady).toBe(true); // モックでは常にtrueを返す
    });
  });

  describe("getPageContent", () => {
    it("should get page content as markdown", async () => {
      const markdown = await apiModule.getPageContent(
        testUserData,
        testSessionId,
        testDocumentData
      );

      expect(typeof markdown).toBe("string");
      expect(markdown.length).toBeGreaterThan(0);
    });
  });

  describe("getChatSummary", () => {
    it("should get chat summary", async () => {
      const summary = await apiModule.getChatSummary(
        testUserData,
        testSessionId,
        testDocumentData
      );

      expect(typeof summary).toBe("string");
      expect(summary).toContain("page,question,answer"); // CSV形式のヘッダーを含む
    });
  });

  describe("selectPage", () => {
    it("should select page without error", async () => {
      await expect(
        apiModule.selectPage(testSessionId, testUserData, testDocumentData, 1)
      ).resolves.not.toThrow();
    });
  });

  describe("getSelectablePages", () => {
    it("should get selectable pages", async () => {
      const pages = await apiModule.getSelectablePages(testSessionId, testDocumentData);

      expect(Array.isArray(pages)).toBe(true);
      
      if (pages.length > 0) {
        const page = pages[0];
        expect(page).toHaveProperty("pageNumber");
        expect(page).toHaveProperty("pagePreview");
        expect(page).toHaveProperty("contentMarkdown");
        expect(typeof page.pageNumber).toBe("number");
        expect(typeof page.pagePreview).toBe("string");
        expect(typeof page.contentMarkdown).toBe("string");
      }
    });
  });


  describe("Error Handling", () => {
    it("should handle invalid session ID gracefully", async () => {
      // 有効だが存在しないセッションIDでテスト
      const result = await apiModule.sendMessage(
        testUserData,
        "nonexistent-session-id",
        "テストメッセージ",
        false
      );

      expect(result).toBeDefined();
    });

    it("should handle invalid user data gracefully", async () => {
      const invalidUserData = {
        userId: "",
        userName: "",
        userDepartment: "",
      };

      const result = await apiModule.sendMessage(
        invalidUserData,
        testSessionId,
        "テストメッセージ",
        false
      );

      expect(result).toBeDefined();
    });
  });

  describe("Concurrent Requests", () => {
    it("should handle concurrent requests", async () => {
      const promises = Array.from({ length: 3 }, (_, i) =>
        apiModule.sendMessage(
          testUserData,
          `${testSessionId}-concurrent-${i}`,
          `並行リクエスト ${i + 1}`,
          false
        )
      );

      const results = await Promise.all(promises);

      expect(results).toHaveLength(3);
      results.forEach((result) => {
        expect(result.content).toBe("モックレスポンス");
        expect(result.displayContent).toBe("モック表示テキスト");
      });
    });
  });
});