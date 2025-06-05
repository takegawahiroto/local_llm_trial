import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
const require = createRequire(import.meta.url);
const { pushSchema } = require("drizzle-kit/api");

import { DIContainer } from "../../shared";
import { registerDrizzlePgTransactionManager } from "../../shared/transaction/drizzle-pg";
import { users } from "../../user/infra/drizzle-pg/schema";
import { UserId, registerUserManagementModule } from "../../user/module";
import { documents, topics } from "../infra/drizzle-pg/schema";
import {
  type AnalysisResultUpdate,
  type DocumentAnalysisQueue,
  DocumentId,
  TopicId,
  type UploadDocumentInput,
  registerTopicManagementModule,
} from "../module";

describe("Document.UseCase", () => {
  let container: DIContainer;
  let client: PGlite;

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
  });

  describe("DocumentUseCaseImpl", () => {
    test("uploadDocument でドキュメントをアップロードできる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザーとトピックを作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      const input: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        filename: "test-document.pdf",
        filePath: "/storage/documents/test-document.pdf",
        fileSize: 1024 * 1024, // 1MB
        mimeType: "application/pdf",
      };

      const documentId = await documentUseCaseInstance.uploadDocument(input);

      expect(documentId).toBeDefined();
      expect(typeof documentId).toBe("string");
    });

    test("getDocumentById でアップロードしたドキュメントを取得できる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "佐藤花子",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      const input: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        filename: "sample.pdf",
        filePath: "/storage/sample.pdf",
        fileSize: 2048,
        mimeType: "application/pdf",
      };

      const documentId = await documentUseCaseInstance.uploadDocument(input);
      const retrievedDocument = await documentUseCaseInstance.getDocumentById(documentId);

      expect(retrievedDocument).not.toBeNull();
      expect(retrievedDocument?.id).toBe(documentId);
      expect(retrievedDocument?.filename).toBe("sample.pdf");
      expect(retrievedDocument?.filePath).toBe("/storage/sample.pdf");
      expect(retrievedDocument?.fileSize).toBe(2048);
      expect(retrievedDocument?.mimeType).toBe("application/pdf");
      expect(retrievedDocument?.ownerId).toBe(userId);
      expect(retrievedDocument?.topicId).toBe(topicId);
      expect(retrievedDocument?.analysisResult?.status).toBe("PENDING");
      expect(retrievedDocument?.uploadedAt).toBeInstanceOf(Date);
    });

    test("存在しないドキュメントを取得するとnullが返される", async () => {
      const { documentUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);

      const nonExistentDocumentId = DocumentId.fromString("non-existent-id");
      const document = await documentUseCaseInstance.getDocumentById(nonExistentDocumentId);

      expect(document).toBeNull();
    });

    test("listDocumentsByTopic でトピック別ドキュメント一覧を取得できる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "山田一郎",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // 複数ドキュメントをアップロード
      const doc1Id = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        filename: "doc1.pdf",
        filePath: "/storage/doc1.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      });

      const doc2Id = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        filename: "doc2.pdf",
        filePath: "/storage/doc2.pdf",
        fileSize: 2048,
        mimeType: "application/pdf",
      });

      const documents = await documentUseCaseInstance.listDocumentsByTopic(topicId);

      expect(documents).toHaveLength(2);
      const documentIds = documents.map((d) => d.id);
      expect(documentIds).toContain(doc1Id);
      expect(documentIds).toContain(doc2Id);
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 複数ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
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

      // 各ユーザーでドキュメントをアップロード
      const user1DocId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: user1Id,
        filename: "user1-doc.pdf",
        filePath: "/storage/user1-doc.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      });

      await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: user2Id,
        filename: "user2-doc.pdf",
        filePath: "/storage/user2-doc.pdf",
        fileSize: 2048,
        mimeType: "application/pdf",
      });

      // ユーザー1のドキュメントのみを取得
      const user1Documents = await documentUseCaseInstance.listDocumentsByOwner(user1Id);

      expect(user1Documents).toHaveLength(1);
      expect(user1Documents[0].id).toBe(user1DocId);
      expect(user1Documents[0].filename).toBe("user1-doc.pdf");
      expect(user1Documents[0].ownerId).toBe(user1Id);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // ドキュメントアップロード
      const documentId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        filename: "delete-test.pdf",
        filePath: "/storage/delete-test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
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
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "解析テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      const documentId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        filename: "analysis-test.pdf",
        filePath: "/storage/analysis-test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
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
      };
      await documentUseCaseInstance.updateAnalysisResult(completedUpdate);

      updatedDocument = await documentUseCaseInstance.getDocumentById(documentId);
      expect(updatedDocument?.analysisResult?.status).toBe("COMPLETED");
      if (updatedDocument?.analysisResult?.status === "COMPLETED") {
        expect(updatedDocument?.analysisResult.outputPath).toBe("/storage/analysis/doc123/");
      }
      expect(updatedDocument?.analyzedAt).toBeInstanceOf(Date);
    });

    test("updateAnalysisResult で解析失敗を記録できる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      const documentId = await documentUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        filename: "error-test.pdf",
        filePath: "/storage/error-test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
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
      expect(updatedDocument?.analyzedAt).toBeInstanceOf(Date);
    });

    test("ファイルサイズ制限を超過するとエラーになる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "サイズテストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      const oversizedInput: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        filename: "huge-file.pdf",
        filePath: "/storage/huge-file.pdf",
        fileSize: 60 * 1024 * 1024, // 60MB (制限は50MB)
        mimeType: "application/pdf",
      };

      await expect(documentUseCaseInstance.uploadDocument(oversizedInput)).rejects.toThrow(
        "File size",
      );
    });

    test("サポートされていないファイル形式だとエラーになる", async () => {
      const { documentUseCase, topicUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 準備
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "形式テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      const unsupportedInput: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        filename: "document.docx",
        filePath: "/storage/document.docx",
        fileSize: 1024,
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      };

      await expect(documentUseCaseInstance.uploadDocument(unsupportedInput)).rejects.toThrow(
        "Unsupported file type",
      );
    });

    test("存在しないトピックにドキュメントをアップロードするとエラーになる", async () => {
      const { documentUseCase } = await import("../module");
      const documentUseCaseInstance = await container.resolve(documentUseCase.token);

      // ユーザーのみ作成（トピックは作成しない）
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const nonExistentTopicId = TopicId.fromString("non-existent-topic");

      const input: UploadDocumentInput = {
        topicId: nonExistentTopicId,
        ownerId: userId,
        filename: "test.pdf",
        filePath: "/storage/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      };

      await expect(documentUseCaseInstance.uploadDocument(input)).rejects.toThrow(
        "Topic not found",
      );
    });
  });
});
