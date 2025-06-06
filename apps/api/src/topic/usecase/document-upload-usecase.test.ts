import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
const require = createRequire(import.meta.url);
const { pushSchema } = require("drizzle-kit/api");

import { TopicId, registerTopicManagementModule, topicUseCase, documentUploadUseCase, documentManagementUseCase } from "..";
import type { UploadDocumentInput, AnalysisResultUpdate } from "./document-upload-usecase";

import { DIContainer } from "@api/shared";
import { registerDrizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";
import { registerUserManagementModule, userUseCase } from "@api/user";
import { users } from "@api/user/infra/drizzle-pg/schema";

import { documents, topics } from "../infra/drizzle-pg/schema";

describe("Document.UploadUseCase", () => {
  let container: DIContainer;
  let client: PGlite;

  // テスト用の一時ファイルを作成
  const createTestFile = (filePath: string, content?: string) => {
    mkdirSync(dirname(filePath), { recursive: true });

    if (content) {
      writeFileSync(filePath, content);
    } else if (filePath.endsWith(".pdf")) {
      // 簡単なPDFヘッダーでfile-typeの検出を可能にする
      const pdfHeader = Buffer.from([
        0x25,
        0x50,
        0x44,
        0x46,
        0x2d,
        0x31,
        0x2e,
        0x34, // %PDF-1.4
        0x0a,
        0x25,
        0xc4,
        0xe5,
        0xf2,
        0xe5,
        0xeb,
        0xa7,
        0xf3,
        0xa0,
        0xd0,
        0xc4,
        0xc6,
        0x0a,
        // 簡単なPDFコンテンツ
        ...Buffer.from(
          "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj xref 0 4 0000000000 65535 f 0000000010 00000 n 0000000053 00000 n 0000000107 00000 n trailer<</Size 4/Root 1 0 R>>startxref 171 %%EOF",
        ),
      ]);
      writeFileSync(filePath, pdfHeader);
    } else {
      writeFileSync(filePath, "dummy file content");
    }
  };

  beforeEach(async () => {
    client = new PGlite();
    const db = drizzle(client);

    // Drizzleスキーマから直接テーブル作成
    const schema = { users, topics, documents };
    const result = await pushSchema(schema, db);
    await result.apply();

    container = new DIContainer();
    registerDrizzlePgTransactionManager(container, db);
    registerUserManagementModule(container, { db: { type: "drizzlePg" } });
    registerTopicManagementModule(container, {
      db: { type: "drizzlePg" },
      analysisQueue: { type: "mock" },
      storage: { type: "local" }
      documentAnalysisQueue: {
        enqueue: async () => {
          // テスト用のモック実装
        },
      },
    });
  });

  afterEach(async () => {
    await client.close();
    // テスト用ファイルをクリーンアップ
    try {
      rmSync("/tmp", { recursive: true, force: true });
    } catch {
      // エラーは無視
    }
  });

  describe("DocumentUploadUseCase", () => {
    test("uploadDocument でドキュメントをアップロードできる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザーとトピックを作成
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/test-document.pdf";
      createTestFile(testFilePath);

      const input: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCaseInstance.uploadDocument(input);

      expect(documentId).toBeDefined();
      expect(typeof documentId).toBe("string");
    });

    test("updateAnalysisResult で解析結果を更新できる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "解析テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/test.pdf");

      const documentId = await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      });

      // 解析中に更新
      const processingUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "PROCESSING",
      };
      await documentUploadUseCaseInstance.updateAnalysisResult(processingUpdate);

      let updatedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(updatedDocument?.analysisResult?.status).toBe("PROCESSING");

      // 解析完了に更新
      const completedUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "COMPLETED",
        outputPath: "/storage/analysis/doc123/",
        summary: "Test document analysis summary",
        title: "Analyzed Test Document",
      };
      await documentUploadUseCaseInstance.updateAnalysisResult(completedUpdate);

      updatedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(updatedDocument?.analysisResult?.status).toBe("COMPLETED");
      if (updatedDocument?.analysisResult?.status === "COMPLETED") {
        expect(updatedDocument?.analysisResult.outputPath).toBe("/storage/analysis/doc123/");
      }
      // analyzedAtフィールドは削除済み（DBレベルのupdated_atを使用）
    });

    test("updateAnalysisResult で解析失敗を記録できる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/test.pdf");

      const documentId = await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      });

      // 解析失敗に更新
      const failedUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "FAILED",
        errorMessage: "PDF parsing failed due to corrupted file",
        retryCount: 1,
      };
      await documentUploadUseCaseInstance.updateAnalysisResult(failedUpdate);

      const updatedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(updatedDocument?.analysisResult?.status).toBe("FAILED");
      if (updatedDocument?.analysisResult?.status === "FAILED") {
        expect(updatedDocument?.analysisResult.errorMessage).toBe(
          "PDF parsing failed due to corrupted file",
        );
        expect(updatedDocument?.analysisResult.retryCount).toBe(1);
      }
      // analyzedAtフィールドは削除済み（DBレベルのupdated_atを使用）
    });

    test("ファイルサイズ制限を超過するとエラーになる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "サイズテストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // 大きなテストファイルを作成（51MB超え）
      const largeContent = "x".repeat(51 * 1024 * 1024); // 51MB
      createTestFile("/tmp/test.pdf", largeContent);

      const oversizedInput: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      };

      await expect(documentUploadUseCaseInstance.uploadDocument(oversizedInput)).rejects.toThrow(
        "File size",
      );
    });

    test("サポートされていないファイル形式だとエラーになる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "形式テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // サポートされていないファイル形式でテストファイルを作成
      createTestFile("/tmp/test.txt", "This is a text file");

      const unsupportedInput: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.txt",
      };

      await expect(documentUploadUseCaseInstance.uploadDocument(unsupportedInput)).rejects.toThrow(
        "Unsupported file type",
      );
    });

    test("存在しないトピックにドキュメントをアップロードするとエラーになる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

      // ユーザーのみ作成（トピックは作成しない）
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const nonExistentTopicId = TopicId.fromString("non-existent-topic");

      // テスト用ファイルを作成
      createTestFile("/tmp/test.pdf");

      const input: UploadDocumentInput = {
        topicId: nonExistentTopicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      };

      await expect(documentUploadUseCaseInstance.uploadDocument(input)).rejects.toThrow(
        "Topic not found",
      );
    });
  });
});
