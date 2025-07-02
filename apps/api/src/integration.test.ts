/** biome-ignore-all lint/suspicious/noExplicitAny: 異常データテストのために必要 */

import { createWriteStream, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { registerUserAuthInfo } from "@repo/basic-auth";
import { basicAuthInfoTable } from "@repo/basic-auth/infra/db-dynamodb";
import {
  getOrCreateChatSession,
  updateAnalysisResult,
  uploadDocument,
  upsertUser,
} from "@repo/core";
import { MockAIChatModule } from "@repo/core/infra/ports/ai-module/mock-ai-module";
import { ChatMessageTable, ChatSessionTable, DocumentTable, UserTable } from "@repo/core/schema";
import { bindPartial } from "@repo/shared";
import dotenv from "dotenv";
import { testClient } from "hono/testing";
import PDFDocument from "pdfkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type App, createApp } from "./app.js";
import { createLocalEnvDependencies } from "./config.js";
import { MockDocumentAnalysisQueue } from "@repo/core/infra/ports/document-analyzer/mock-document-analyzer";

const createTestFile = async (filename: string, content?: string) => {
  const tempDir = mkdtempSync(`${tmpdir()}/test-file`);
  const filePath = `${tempDir}/${filename}`;

  mkdirSync(dirname(filePath), { recursive: true });

  if (content) {
    writeFileSync(filePath, content);
  } else if (filePath.endsWith(".pdf")) {
    await new Promise((resolve, reject) => {
      const doc = new PDFDocument();
      const strem = createWriteStream(filePath);
      doc.pipe(strem);
      doc.fontSize(25).text("ダミーPDFファイル", {
        align: "center",
      });
      doc.moveDown();
      doc.fontSize(16).text("これは Node.js と pdfkit ライブラリで生成されました。", {
        align: "left",
        indent: 20,
        height: 100,
        lineGap: 10,
      });
      strem.on("finish", () => {
        resolve(filePath);
      });
      strem.on("error", (err) => {
        reject(err);
      });

      doc.end();
    });
  } else {
    writeFileSync(filePath, "dummy file content");
  }
  return filePath;
};

describe("API Integration Tests", () => {
  const deleteTables: (() => Promise<void>)[] = [];
  let testDocumentId: string | null = null;
  let sessionId: string | null = null;
  let testFilePath: string | null = null;

  let testApp: App;

  const authHeader = "Basic dGVzdC11c2VyOnRlc3QtcGFzc3dvcmQ="; // test-user:test-password

  beforeAll(async () => {
    dotenv.config({ path: ".env.local" });
    const { config, deps, diContainer, resolveAll } = await createLocalEnvDependencies({
      dynamoDBTableNames: {
        user: "integ-test-user",
        document: "integ-test-document",
        chatSession: "integ-test-chat-session",
        chatMessage: "integ-test-chat-message",
      },
      basicAuthTableName: "integ-test-basic-auth-info",
    });

    for (const [name, schema] of Object.entries({
      [config.dynamodbTableNames.user]: UserTable,
      [config.dynamodbTableNames.chatSession]: ChatSessionTable,
      [config.dynamodbTableNames.chatMessage]: ChatMessageTable,
      [config.dynamodbTableNames.document]: DocumentTable,
      [config.dynamodbTableNames.basicAuthInfo]: basicAuthInfoTable,
    })) {
      deleteTables.push(
        await schema.createTestTable(await diContainer.resolve(deps.dynamodbDocClient), name),
      );
    }

    diContainer.overrideValue(deps.aiModulePort, new MockAIChatModule());
    diContainer.overrideValue(deps.documentAnalysisQueue, new MockDocumentAnalysisQueue());

    const allDeps = await resolveAll();

    try {
      // Create complete user profiles for testing
      const testUserId = "test-user-id";
      const adminUserId = "admin-user-id";

      const upsertUserUseCase = bindPartial(upsertUser, allDeps);
      await upsertUserUseCase({
        input: {
          id: testUserId,
          name: "Test User",
          department: "Test Department",
        },
      });
      await upsertUserUseCase({
        input: {
          id: adminUserId,
          name: "Admin User",
          department: "Admin Department",
        },
      });

      const registerUserAuthInfoUseCase = bindPartial(registerUserAuthInfo, allDeps);

      await registerUserAuthInfoUseCase({
        input: {
          userId: testUserId,
          username: "test-user",
          password: "test-password",
        },
      });
      await registerUserAuthInfoUseCase({
        input: {
          userId: adminUserId,
          username: "admin",
          password: "admin-password",
        },
      });

      testFilePath = await createTestFile("test-document.pdf", undefined);

      testDocumentId = await bindPartial(
        uploadDocument,
        allDeps,
      )({
        input: {
          ownerId: testUserId,
          tempLocalFilePath: testFilePath,
          title: "Test Document",
        },
      });
      await bindPartial(
        updateAnalysisResult,
        allDeps,
      )({
        input: {
          documentId: testDocumentId,
          result: {
            status: "COMPLETED",
            imageBasePath: "/images",
            outputJsonPath: "/output",
            summary: "Test document analysis summary",
          },
        },
      });

      sessionId = await bindPartial(
        getOrCreateChatSession,
        allDeps,
      )({
        input: {
          documentId: testDocumentId,
          userId: testUserId,
        },
      });

      testApp = await createApp(allDeps, {
        apiKey: "dummy-api-key",
        region: "dummy-region",
      });

      console.log(`Created test document with ID: ${testDocumentId}`);
    } catch (error) {
      if (error instanceof Error && error.message.includes("already exists")) {
        console.warn(`Failed to create test users: ${String(error)}`);
      } else {
        throw error; // Re-throw unexpected errors
      }
    }

    // Test users are automatically created by the server when TEST_USER_SETUP=true
    console.log("Test server started with automatic test user setup");
  });

  afterAll(async () => {
    if (deleteTables) {
      for (const deleteTable of deleteTables) {
        await deleteTable();
      }
    }
    if (testFilePath) {
      await fs.unlink(testFilePath);
    }
  });

  describe("Health Check", () => {
    it("ヘルスチェックのステータスを返す", async () => {
      const response = await testClient(testApp).health.$get();
      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data).toEqual({ status: "ok" });
    });
  });

  describe("Authentication", () => {
    it("認証なしのリクエストを拒否する", async () => {
      const response = await testClient(testApp).api.documents.$get();
      expect(response.status).toBe(401);
    });

    it("有効な認証でリクエストを受け入れる", async () => {
      const response = await testClient(testApp).api.documents.$get(
        {},
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );
      // Should succeed with test user auth
      expect(response.status).toBe(200);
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

    // region and api key is dummy values for testing
  });

  describe("Document API", () => {
    it("認証付きでドキュメントリストを取得する", async () => {
      const response = await testClient(testApp).api.documents.$get(
        {},
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );
      expect(response.status).toBe(200);
      if (response.ok) {
        const data = await response.json();
        expect(Array.isArray(data.documents)).toBe(true);
      }
    });

    it("認証付きでドキュメント未発見エラーを処理する", async () => {
      const response = await testClient(testApp).api.documents[":document_id"].$get(
        {
          param: {
            document_id: "non-existent-id",
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );
      expect(response.status).toBe(404);

      const data = await response.json();
      expect(data).toHaveProperty("error", "Document not found");
    });

    it("認証付きでファイルアップロード要件を検証する", async () => {
      const formData = new FormData();
      // Missing required fields

      const response = await testClient(testApp).api.documents.upload.$post(
        {
          form: formData,
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(400);
      const data = await response.json();
      expect(data).toHaveProperty("error", "Missing required fields");
    });
  });

  describe("Chat API", () => {
    it("認証付きでテキスト修正入力を検証する", async () => {
      const response = await testClient(testApp).api.chat["correct-transcription"].$post(
        {
          json: {} as any,
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(400);
    });

    it("有効な入力と認証でテキスト修正を処理する", async () => {
      const response = await testClient(testApp).api.chat["correct-transcription"].$post(
        {
          json: {
            message: "test message",
            context: {
              lastMessages: [],
              documentContent: "test content",
            },
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(200);
    });

    it("認証付きでチャットセッションエンドポイントを検証する", async () => {
      // Test chat message endpoint
      const testSessionId = sessionId || "test-session-id";
      const chatResponse = await testClient(testApp).api.chat[":session_id"].$post(
        {
          param: {
            session_id: testSessionId,
          },
          json: {
            humanMessage: "Hello",
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(chatResponse.status).toBe(200);
    });

    it("認証付きでチャット準備エンドポイントを処理する", async () => {
      const testSessionId = sessionId || "test-session-id";
      const prepareResponse = await testClient(testApp).api.chat[":session_id"].prepare.$post(
        {
          param: {
            session_id: testSessionId,
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(prepareResponse.status).toBe(200);
    });

    it("認証付きでチャット準備状態確認を処理する", async () => {
      const testSessionId = sessionId || "test-session-id";

      const readyResponse = await testClient(testApp).api.chat[":session_id"].ready.$get(
        {
          param: {
            session_id: testSessionId,
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(readyResponse.status).toBe(200);
    });

    it("認証付きでページ選択入力を検証する", async () => {
      const response = await testClient(testApp).api["select-page"][":document_id"].$post(
        {
          param: {
            document_id: testDocumentId || "fallback-id",
          },
          json: {
            pageNumber: 0, // Invalid page number
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(400);
    });

    it("チャット開始エンドポイントで認証が必要である", async () => {
      const response = await testClient(testApp).api.chat.open.$post({
        json: {
          documentId: "test-document-id",
        },
      });

      expect(response.status).toBe(401);
    });

    it("チャット開始エンドポイントでドキュメントIDを検証する", async () => {
      const response = await testClient(testApp).api.chat.open.$post(
        {
          json: {} as any, // Invalid structure, missing documentId
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(400);
    });

    it("チャット開始エンドポイントで空のドキュメントIDを検証する", async () => {
      const response = await testClient(testApp).api.chat.open.$post(
        {
          json: {
            documentId: "", // Empty documentId
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(400);
    });

    it("有効なドキュメントIDと認証でセッションIDを返す", async () => {
      const response = await testClient(testApp).api.chat.open.$post(
        {
          json: {
            documentId: testDocumentId || "fallback-id",
          },
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(200);

      if (response.status === 200) {
        const data = await response.json();
        expect(data).toHaveProperty("sessionId");
        expect(typeof data.sessionId).toBe("string");
      }
    });
  });

  describe("Error Handling", () => {
    it("認証付きで不正な形式のJSONを処理する", async () => {
      const response = await testClient(testApp).api.chat["correct-transcription"].$post(
        {
          json: {} as {
            message: string;
            context: { lastMessages: string[]; documentContent: string };
          }, // Invalid structure
        },
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );

      expect(response.status).toBe(400);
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
});
