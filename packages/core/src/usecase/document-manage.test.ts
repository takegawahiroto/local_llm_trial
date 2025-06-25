import { beforeEach, describe, expect, test } from "vitest";
import {
  createDocumentAnalysisQueuePorts,
  createDocumentManagementUseCase,
  createDocumentMetadataExtractorPorts,
  createDocumentStoragePorts,
  createDocumentUploadUseCase,
  createUserProfileUseCase,
} from "../deps.js";
import { DocumentAccessDeniedError } from "../domain/document/index.js";
import type { DocumentManagementUseCase } from "./document-manage.js";
import type { DocumentUploadUseCase } from "./document-upload.js";
import { createTempDir, createTestFile, setupDb } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("Document.ManagementUseCase", () => {
  let userUseCase: UserProfileUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let documentManagementUseCase: DocumentManagementUseCase;
  let testFilePath: string;

  beforeEach(async () => {
    const tempDir = createTempDir();
    const { transactionManager, repositories } = await setupDb();

    // Create ports
    const documentStoragePorts = await createDocumentStoragePorts();
    const documentMetadataExtractorPorts = await createDocumentMetadataExtractorPorts();
    const documentAnalysisQueuePorts = await createDocumentAnalysisQueuePorts();

    const documentStorage = await documentStoragePorts.local(tempDir);
    const documentMetadataExtractor = await documentMetadataExtractorPorts.pdfjs();
    const documentAnalysisQueue = await documentAnalysisQueuePorts.mock();

    // Create use cases
    userUseCase = createUserProfileUseCase({
      transactionManager,
      userRepository: repositories.userRepository,
    });

    documentUploadUseCase = createDocumentUploadUseCase({
      transactionManager,
      documentRepository: repositories.documentRepository,
      documentStorage,
      metadataExtractor: documentMetadataExtractor,
      analysisQueue: documentAnalysisQueue,
    });

    documentManagementUseCase = createDocumentManagementUseCase({
      transactionManager,
      documentRepository: repositories.documentRepository,
    });

    testFilePath = await createTestFile("sample.pdf");
  });

  describe("DocumentManagementUseCase", () => {
    test("getDocumentById でドキュメントを取得できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "テストユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // ドキュメント取得
      const retrievedDocument = await documentManagementUseCase.getDocumentById(documentId, userId);

      expect(retrievedDocument).not.toBeNull();
      expect(retrievedDocument?.id).toBe(documentId);
      expect(retrievedDocument?.filename).toBe("sample.pdf");
      expect(retrievedDocument?.ownerId).toBe(userId);
    });

    test("存在しないドキュメントを取得するとnullが返される", async () => {
      const userId = await userUseCase.createUser({
        name: "テストユーザー",
        roles: ["expert"],
      });

      const document = await documentManagementUseCase.getDocumentById("non-existent-id", userId);

      expect(document).toBeNull();
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      const userId = await userUseCase.createUser({
        name: "テストユーザー",
        roles: ["expert"],
      });

      // 複数ドキュメントをアップロード
      const uploadInput1 = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const uploadInput2 = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      await documentUploadUseCase.uploadDocument(uploadInput1);
      await documentUploadUseCase.uploadDocument(uploadInput2);

      const documents = await documentManagementUseCase.listDocumentsByOwner(userId);

      expect(documents).toHaveLength(2);
      expect(documents[0].ownerId).toBe(userId);
      expect(documents[1].ownerId).toBe(userId);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 削除前確認
      const documentBeforeDelete = await documentManagementUseCase.getDocumentById(
        documentId,
        userId,
      );
      expect(documentBeforeDelete).not.toBeNull();

      // ドキュメント削除
      await documentManagementUseCase.deleteDocumentById(documentId, userId);

      // 削除後確認
      const documentAfterDelete = await documentManagementUseCase.getDocumentById(
        documentId,
        userId,
      );
      expect(documentAfterDelete).toBeNull();
    });

    test("他の所有者のドキュメントを取得しようとするとアクセス拒否エラーになる", async () => {
      const ownerId = await userUseCase.createUser({
        name: "所有者",
        roles: ["expert"],
      });

      const otherUserId = await userUseCase.createUser({
        name: "他のユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: ownerId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 所有者は取得できる
      const ownerDocument = await documentManagementUseCase.getDocumentById(documentId, ownerId);
      expect(ownerDocument).not.toBeNull();

      // 他のユーザーは取得できない
      await expect(
        documentManagementUseCase.getDocumentById(documentId, otherUserId),
      ).rejects.toThrow(DocumentAccessDeniedError);
    });

    test("他の所有者のドキュメントを削除しようとするとアクセス拒否エラーになる", async () => {
      const ownerId = await userUseCase.createUser({
        name: "所有者",
        roles: ["expert"],
      });

      const otherUserId = await userUseCase.createUser({
        name: "他のユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: ownerId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 他のユーザーは削除できない
      await expect(
        documentManagementUseCase.deleteDocumentById(documentId, otherUserId),
      ).rejects.toThrow(DocumentAccessDeniedError);
    });

    test("存在しないドキュメントを削除しようとするとエラーになる", async () => {
      const userId = await userUseCase.createUser({
        name: "削除エラーテストユーザー",
        roles: ["expert"],
      });

      // 存在しないドキュメントIDで削除
      await expect(
        documentManagementUseCase.deleteDocumentById("non-existent-document-id", userId),
      ).rejects.toThrow("Document not found");
    });

    test("listDocumentsByOwner で分析結果が除外されることを確認", async () => {
      const userId = await userUseCase.createUser({
        name: "分析結果テストユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 分析結果を設定
      await documentUploadUseCase.updateAnalysisResult({
        documentId,
        status: "COMPLETED",
        outputPath: "/test/output",
        summary: "テスト概要",
        title: "テストタイトル",
        imageBasePath: "test/images/",
      });

      const documents = await documentManagementUseCase.listDocumentsByOwner(userId);

      expect(documents).toHaveLength(1);
      // analysisResultが除外されていることを確認
      expect(documents[0]).not.toHaveProperty("analysisResult");
      expect(documents[0]).toHaveProperty("id");
      expect(documents[0]).toHaveProperty("filename");
    });
  });
});
