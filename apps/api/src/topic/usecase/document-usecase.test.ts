import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
const require = createRequire(import.meta.url);
const { pushSchema } = require("drizzle-kit/api");

import {
  type AnalysisResultUpdate,
  DocumentId,
  TopicId,
  type UploadDocumentInput,
  documentUseCase,
  registerTopicManagementModule,
  topicUseCase,
} from "..";

import { DIContainer } from "@api/shared";
import { registerDrizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";
import { registerUserManagementModule, userUseCase } from "@api/user";
import { users } from "@api/user/infra/drizzle-pg/schema";

import { documents, topics } from "../infra/drizzle-pg/schema";

describe("Document.UseCase", () => {
  let container: DIContainer;
  let client: PGlite;

  // テスト用の一時ファイルを作成
  const createTestFile = (filePath: string, content?: string) => {
    mkdirSync(dirname(filePath), { recursive: true });
    
    if (content) {
      writeFileSync(filePath, content);
    } else if (filePath.endsWith('.pdf')) {
      // 簡単なPDFヘッダーでfile-typeの検出を可能にする
      const pdfHeader = Buffer.from([
        0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, // %PDF-1.4
        0x0a, 0x25, 0xc4, 0xe5, 0xf2, 0xe5, 0xeb, 0xa7, 0xf3, 0xa0, 0xd0, 0xc4, 0xc6, 0x0a,
        // 簡単なPDFコンテンツ
        ...Buffer.from('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj xref 0 4 0000000000 65535 f 0000000010 00000 n 0000000053 00000 n 0000000107 00000 n trailer<</Size 4/Root 1 0 R>>startxref 171 %%EOF')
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
    registerUserManagementModule(container, { impl: { type: "drizzlePg" } });
    registerTopicManagementModule(container, {
      impl: { type: "drizzlePg" },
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

  describe("DocumentUseCaseImpl", () => {
    test("uploadDocument でドキュメントをアップロードできる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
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

      const documentId = await documentUseCaseInstance.uploadDocument(input);

      expect(documentId).toBeDefined();
      expect(typeof documentId).toBe("string");
    });

    test("getDocumentById でアップロードしたドキュメントを取得できる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "佐藤花子",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestFile(testFilePath);

      const input: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUseCaseInstance.uploadDocument(input);
      const retrievedDocument = await documentUseCaseInstance.getDocumentById(documentId);

      expect(retrievedDocument).not.toBeNull();
      expect(retrievedDocument?.id).toBe(documentId);
      // filename, filePath, fileSizeはFileProcessorとDocumentStorageの実装に依存
      expect(retrievedDocument?.filename).toBeDefined();
      expect(retrievedDocument?.filePath).toBeDefined();
      expect(retrievedDocument?.fileSize).toBeGreaterThan(0);
      expect(retrievedDocument?.mimeType).toBe("application/pdf");
      expect(retrievedDocument?.ownerId).toBe(userId);
      expect(retrievedDocument?.topicId).toBe(topicId);
      expect(retrievedDocument?.analysisResult?.status).toBe("PENDING");
      // uploadedAtフィールドは削除済み（DBレベルのcreated_atを使用）
    });

    test("存在しないドキュメントを取得するとnullが返される", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);

      const nonExistentDocumentId = DocumentId.fromString("non-existent-id");
      const document = await documentUseCaseInstance.getDocumentById(nonExistentDocumentId);

      expect(document).toBeNull();
    });

    test("listDocumentsByTopic でトピック別ドキュメント一覧を取得できる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "山田一郎",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/doc1.pdf");
      createTestFile("/tmp/doc2.pdf");

      // 複数ドキュメントをアップロード
      const doc1Id = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/doc1.pdf",
      });

      const doc2Id = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/doc2.pdf",
      });

      const documents = await documentUseCaseInstance.listDocumentsByTopic(topicId);

      expect(documents).toHaveLength(2);
      const documentIds = documents.map((d) => d.id);
      expect(documentIds).toContain(doc1Id);
      expect(documentIds).toContain(doc2Id);
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 複数ユーザー作成
      const userUseCaseInstance = await container.resolve(userUseCase);
      const user1Id = await userUseCaseInstance.createUser({
        name: "ユーザー1",
        roles: ["expert"],
      });
      const user2Id = await userUseCaseInstance.createUser({
        name: "ユーザー2",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "共通トピック",
        creatorId: user1Id,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/user1-doc.pdf");
      createTestFile("/tmp/user2-doc.pdf");

      // 各ユーザーでドキュメントをアップロード
      const user1DocId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: user1Id,
        tempLocalFilePath: "/tmp/user1-doc.pdf",
      });

      await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: user2Id,
        tempLocalFilePath: "/tmp/user2-doc.pdf",
      });

      // ユーザー1のドキュメントのみを取得
      const user1Documents = await documentUseCaseInstance.listDocumentsByOwner(user1Id);

      expect(user1Documents).toHaveLength(1);
      expect(user1Documents[0].id).toBe(user1DocId);
      // filenameはFileProcessorの実装に依存
      expect(user1Documents[0].filename).toBeDefined();
      expect(user1Documents[0].ownerId).toBe(user1Id);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/test.pdf");

      // ドキュメントアップロード
      const documentId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      });

      // 作成確認
      const createdDocument = await documentUseCaseInstance.getDocumentById(documentId);
      expect(createdDocument).not.toBeNull();

      // ドキュメント削除
      await documentUseCaseInstance.deleteDocumentById(documentId);

      // 削除確認
      const deletedDocument = await documentUseCaseInstance.getDocumentById(documentId);
      expect(deletedDocument).toBeNull();
    });

    test("updateAnalysisResult で解析結果を更新できる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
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

      const documentId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      });

      // 解析中に更新
      const processingUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "PROCESSING",
      };
      await documentUseCaseInstance.updateAnalysisResult(processingUpdate);

      let updatedDocument = await documentUseCaseInstance.getDocumentById(documentId);
      expect(updatedDocument?.analysisResult?.status).toBe("PROCESSING");

      // 解析完了に更新
      const completedUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "COMPLETED",
        outputPath: "/storage/analysis/doc123/",
        summary: "Test document analysis summary",
        title: "Analyzed Test Document",
      };
      await documentUseCaseInstance.updateAnalysisResult(completedUpdate);

      updatedDocument = await documentUseCaseInstance.getDocumentById(documentId);
      expect(updatedDocument?.analysisResult?.status).toBe("COMPLETED");
      if (updatedDocument?.analysisResult?.status === "COMPLETED") {
        expect(updatedDocument?.analysisResult.outputPath).toBe("/storage/analysis/doc123/");
      }
      // analyzedAtフィールドは削除済み（DBレベルのupdated_atを使用）
    });

    test("updateAnalysisResult で解析失敗を記録できる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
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

      const documentId = await documentUseCaseInstance.uploadDocument({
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
      await documentUseCaseInstance.updateAnalysisResult(failedUpdate);

      const updatedDocument = await documentUseCaseInstance.getDocumentById(documentId);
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
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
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

      await expect(documentUseCaseInstance.uploadDocument(oversizedInput)).rejects.toThrow(
        "File size",
      );
    });

    test("サポートされていないファイル形式だとエラーになる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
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

      await expect(documentUseCaseInstance.uploadDocument(unsupportedInput)).rejects.toThrow(
        "Unsupported file type",
      );
    });

    test("存在しないトピックにドキュメントをアップロードするとエラーになる", async () => {
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);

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

      await expect(documentUseCaseInstance.uploadDocument(input)).rejects.toThrow(
        "Topic not found",
      );
    });
  });
});
