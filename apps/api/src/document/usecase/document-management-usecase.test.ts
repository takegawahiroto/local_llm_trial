import { beforeEach, describe, expect, test } from "vitest";

import { createTestPdfFile, setupPgLiteDb } from "@api/test-shared";
import { DIContainer } from "@api/shared";
import { registerUserContext, userUseCase } from "@api/user";

import {
  DocumentId,
  documentManagementUseCase,
  documentUploadUseCase,
  registerDocumentManagementUseCase,
  type UploadDocumentInput,
} from "..";

describe("Document.ManagementUseCase", () => {
  let container: DIContainer;

  beforeEach(async () => {
    container = new DIContainer();
    await setupPgLiteDb(container);

    registerUserContext(container, { db: { type: "drizzlePg" } });
    registerDocumentManagementUseCase(container, { db: { type: "drizzlePg" } });
  });

  describe("DocumentManagementUseCase", () => {
    test("getDocumentById でアップロードしたドキュメントを取得できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "佐藤花子",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestPdfFile(testFilePath);

      const input: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCaseInstance.uploadDocument(input);
      const retrievedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);

      expect(retrievedDocument).not.toBeNull();
      expect(retrievedDocument?.id).toBe(documentId);
      // filename, filePath, fileSizeはFileProcessorとDocumentStorageの実装に依存
      expect(retrievedDocument?.filename).toBeDefined();
      expect(retrievedDocument?.filePath).toBeDefined();
      expect(retrievedDocument?.fileSize).toBeGreaterThan(0);
      expect(retrievedDocument?.mimeType).toBe("application/pdf");
      expect(retrievedDocument?.ownerId).toBe(userId);
      expect(retrievedDocument?.analysisResult?.status).toBe("PENDING");
      // uploadedAtフィールドは削除済み（DBレベルのcreated_atを使用）
    });

    test("存在しないドキュメントを取得するとnullが返される", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);

      const nonExistentDocumentId = DocumentId.fromString("non-existent-id");
      const document =
        await documentManagementUseCaseInstance.getDocumentById(nonExistentDocumentId);

      expect(document).toBeNull();
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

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

      // テスト用ファイルを作成
      createTestPdfFile("/tmp/user1-doc.pdf");
      createTestPdfFile("/tmp/user2-doc.pdf");

      // 各ユーザーでドキュメントをアップロード
      const user1DocId = await documentUploadUseCaseInstance.uploadDocument({
        ownerId: user1Id,
        tempLocalFilePath: "/tmp/user1-doc.pdf",
      });

      await documentUploadUseCaseInstance.uploadDocument({
        ownerId: user2Id,
        tempLocalFilePath: "/tmp/user2-doc.pdf",
      });

      // ユーザー1のドキュメントのみを取得
      const user1Documents = await documentManagementUseCaseInstance.listDocumentsByOwner(user1Id);

      expect(user1Documents).toHaveLength(1);
      expect(user1Documents[0].id).toBe(user1DocId);
      // filenameはFileProcessorの実装に依存
      expect(user1Documents[0].filename).toBeDefined();
      expect(user1Documents[0].ownerId).toBe(user1Id);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      createTestPdfFile("/tmp/test.pdf");

      // ドキュメントアップロード
      const documentId = await documentUploadUseCaseInstance.uploadDocument({
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      });

      // 作成確認
      const createdDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(createdDocument).not.toBeNull();

      // ドキュメント削除
      await documentManagementUseCaseInstance.deleteDocumentById(documentId);

      // 削除確認
      const deletedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(deletedDocument).toBeNull();
    });
  });
});
