import { beforeEach, describe, expect, test } from "vitest";

import { createTempDir, createTestFile, setupPgLiteDb } from "@core/test-shared";
import { DIContainer } from "@core/shared";
import { registerUserContext, type UserUseCase, userUseCaseProvider } from "@core/user";

import {
  DocumentId,
  documentManagementUseCaseProvider,
  documentUploadUseCaseProvider,
  type UploadDocumentInput,
  type DocumentManagementUseCase,
  type DocumentUploadUseCase,
  LocalDocumentStorage,
  registerDocumentContext,
} from "..";

describe("Document.ManagementUseCase", () => {
  let userUseCase: UserUseCase;
  let documentManagementUseCase: DocumentManagementUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;

  let testFilePath: string;

  beforeEach(async () => {
    const container = new DIContainer();
    const tempDir = createTempDir();
    await setupPgLiteDb(container);

    registerUserContext(container, { db: { type: "drizzlePg" } });
    registerDocumentContext(container, {
      db: { type: "drizzlePg" },
      storage: new LocalDocumentStorage(tempDir),
      analysisQueue: {
        enqueue: async () => {},
      },
    });

    userUseCase = await container.resolve(userUseCaseProvider);
    documentManagementUseCase = await container.resolve(documentManagementUseCaseProvider);
    documentUploadUseCase = await container.resolve(documentUploadUseCaseProvider);

    testFilePath = await createTestFile("sample.pdf");
  });

  describe("DocumentManagementUseCase", () => {
    test("getDocumentById でアップロードしたドキュメントを取得できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "佐藤花子",
        roles: ["expert"],
      });

      const input: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(input);
      const retrievedDocument = await documentManagementUseCase.getDocumentById(documentId);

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
      const nonExistentDocumentId = DocumentId.fromString("non-existent-id");
      const document = await documentManagementUseCase.getDocumentById(nonExistentDocumentId);

      expect(document).toBeNull();
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      // 複数ユーザー作成
      const user1Id = await userUseCase.createUser({
        name: "ユーザー1",
        roles: ["expert"],
      });
      const user2Id = await userUseCase.createUser({
        name: "ユーザー2",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const user1doc = await createTestFile("user1-doc.pdf");
      const user2doc = await createTestFile("user2-doc.pdf");

      // 各ユーザーでドキュメントをアップロード
      const user1DocId = await documentUploadUseCase.uploadDocument({
        ownerId: user1Id,
        tempLocalFilePath: user1doc,
      });

      await documentUploadUseCase.uploadDocument({
        ownerId: user2Id,
        tempLocalFilePath: user2doc,
      });

      // ユーザー1のドキュメントのみを取得
      const user1Documents = await documentManagementUseCase.listDocumentsByOwner(user1Id);

      expect(user1Documents).toHaveLength(1);
      expect(user1Documents[0].id).toBe(user1DocId);
      // filenameはFileProcessorの実装に依存
      expect(user1Documents[0].filename).toBeDefined();
      expect(user1Documents[0].ownerId).toBe(user1Id);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      // ドキュメントアップロード
      const documentId = await documentUploadUseCase.uploadDocument({
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      });

      // 作成確認
      const createdDocument = await documentManagementUseCase.getDocumentById(documentId);
      expect(createdDocument).not.toBeNull();

      // ドキュメント削除
      await documentManagementUseCase.deleteDocumentById(documentId);

      // 削除確認
      const deletedDocument = await documentManagementUseCase.getDocumentById(documentId);
      expect(deletedDocument).toBeNull();
    });
  });
});
