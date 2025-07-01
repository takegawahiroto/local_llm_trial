import { beforeEach, describe, expect, test } from "vitest";
import { DocumentAccessDeniedError } from "../domain/document/index.js";
import type { DocumentAnalysisUpdate, DocumentManagementUseCase } from "./document-manage.js";
import type { DocumentUploadUseCase } from "./document-upload.js";
import { createTestFile, setupDbAndContainer } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("Document.ManagementUseCase", () => {
  let userUseCase: UserProfileUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let documentManagementUseCase: DocumentManagementUseCase;
  let testFilePath: string;

  beforeEach(async () => {
    const { tokens, container } = await setupDbAndContainer();

    // Create use cases
    userUseCase = await container.resolve(tokens.userProfileUseCase);
    documentUploadUseCase = await container.resolve(tokens.documentUploadUseCase);
    documentManagementUseCase = await container.resolve(tokens.documentManagementUseCase);
    testFilePath = await createTestFile("sample.pdf");
  });

  describe("DocumentManagementUseCase", () => {
    test("getDocumentById でドキュメントを取得できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-1",
        name: "テストユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "サンプルドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // ドキュメント取得
      const retrievedDocument = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: userId,
      });

      expect(retrievedDocument).not.toBeNull();
      expect(retrievedDocument?.id).toBe(documentId);
      expect(retrievedDocument?.filename).toBe("sample.pdf");
      expect(retrievedDocument?.ownerId).toBe(userId);
    });

    test("存在しないドキュメントを取得するとnullが返される", async () => {
      const userId = await userUseCase.upsertUser({
        id: "test-user-2",
        name: "テストユーザー",
        roles: ["expert"],
      });

      const document = await documentManagementUseCase.getDocumentById({
        documentId: "non-existent-id",
        requestUserId: userId,
      });

      expect(document).toBeNull();
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      const userId = await userUseCase.upsertUser({
        id: "test-user-3",
        name: "テストユーザー",
        roles: ["expert"],
      });

      // 複数ドキュメントをアップロード
      const uploadInput1 = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "ドキュメント1",
      };

      const uploadInput2 = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "ドキュメント2",
      };

      await documentUploadUseCase.uploadDocument(uploadInput1);
      await documentUploadUseCase.uploadDocument(uploadInput2);

      const documents = await documentManagementUseCase.listDocumentsByOwner({ ownerId: userId });

      expect(documents).toHaveLength(2);
      expect(documents[0].ownerId).toBe(userId);
      expect(documents[1].ownerId).toBe(userId);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-4",
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "削除テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 削除前確認
      const documentBeforeDelete = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: userId,
      });
      expect(documentBeforeDelete).not.toBeNull();

      // ドキュメント削除
      await documentManagementUseCase.deleteDocumentById({ documentId, requestUserId: userId });

      // 削除後確認
      const documentAfterDelete = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: userId,
      });
      expect(documentAfterDelete).toBeNull();
    });

    test("他の所有者のドキュメントを取得しようとするとアクセス拒否エラーになる", async () => {
      const ownerId = await userUseCase.upsertUser({
        id: "owner-user",
        name: "所有者",
        roles: ["expert"],
      });

      const otherUserId = await userUseCase.upsertUser({
        id: "other-user",
        name: "他のユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: ownerId,
        tempLocalFilePath: testFilePath,
        title: "所有者のドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 所有者は取得できる
      const ownerDocument = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: ownerId,
      });
      expect(ownerDocument).not.toBeNull();

      // 他のユーザーは取得できない
      await expect(
        documentManagementUseCase.getDocumentById({ documentId, requestUserId: otherUserId }),
      ).rejects.toThrow(DocumentAccessDeniedError);
    });

    test("他の所有者のドキュメントを削除しようとするとアクセス拒否エラーになる", async () => {
      const ownerId = await userUseCase.upsertUser({
        id: "owner-user-2",
        name: "所有者",
        roles: ["expert"],
      });

      const otherUserId = await userUseCase.upsertUser({
        id: "other-user-2",
        name: "他のユーザー",
        roles: ["expert"],
      });

      const uploadInput = {
        ownerId: ownerId,
        tempLocalFilePath: testFilePath,
        title: "所有者のドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 他のユーザーは削除できない
      await expect(
        documentManagementUseCase.deleteDocumentById({ documentId, requestUserId: otherUserId }),
      ).rejects.toThrow(DocumentAccessDeniedError);
    });

    test("存在しないドキュメントを削除しようとするとエラーになる", async () => {
      const userId = await userUseCase.upsertUser({
        id: "test-user-5",
        name: "削除エラーテストユーザー",
        roles: ["expert"],
      });

      // 存在しないドキュメントIDで削除
      await expect(
        documentManagementUseCase.deleteDocumentById({
          documentId: "non-existent-document-id",
          requestUserId: userId,
        }),
      ).rejects.toThrow("Document not found");
    });

    test("updateAnalysisResult で解析結果を更新できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-6",
        name: "解析テストユーザー",
        roles: ["expert"],
      });

      const documentId = await documentUploadUseCase.uploadDocument({
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "解析テストドキュメント",
      });
      const doc = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: userId,
      });
      expect(doc?.analysisResult?.status).toBe("PENDING");

      // 解析完了に更新
      const completedUpdate: DocumentAnalysisUpdate = {
        documentId: documentId,
        result: {
          status: "COMPLETED",
          outputJsonPath: "/storage/analysis/doc123/",
          summary: "Test document analysis summary",
          imageBasePath: "test/images/doc123/",
        },
      };
      await documentManagementUseCase.updateAnalysisResult(completedUpdate);

      const updatedDocument = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: userId,
      });
      expect(updatedDocument?.analysisResult?.status).toBe("COMPLETED");
      if (updatedDocument?.analysisResult?.status === "COMPLETED") {
        expect(updatedDocument?.analysisResult.outputJsonPath).toBe("/storage/analysis/doc123/");
      }
    });

    test("updateAnalysisResult で解析失敗を記録できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-7",
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const documentId = await documentUploadUseCase.uploadDocument({
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "エラー解析テストドキュメント",
      });

      // 解析失敗に更新
      const failedUpdate: DocumentAnalysisUpdate = {
        documentId: documentId,
        result: {
          status: "FAILED",
          errorMessage: "PDF parsing failed due to corrupted file",
        },
      };
      await documentManagementUseCase.updateAnalysisResult(failedUpdate);

      const updatedDocument = await documentManagementUseCase.getDocumentById({
        documentId,
        requestUserId: userId,
      });
      expect(updatedDocument?.analysisResult?.status).toBe("FAILED");
      if (updatedDocument?.analysisResult?.status === "FAILED") {
        expect(updatedDocument?.analysisResult.errorMessage).toBe(
          "PDF parsing failed due to corrupted file",
        );
        // retryCountは現在のスキーマでサポートされていない
        // expect(updatedDocument?.analysisResult.retryCount).toBe(1);
      }
    });

    test("存在しないドキュメントの解析結果を更新するとエラーになる", async () => {
      const failedUpdate = {
        documentId: "non-existent-document-id",
        status: "COMPLETED" as const,
        outputPath: "/test/output",
        summary: "テスト概要",
        title: "テストタイトル",
        imageBasePath: "test/images/doc123/",
      };

      await expect(
        documentManagementUseCase.updateAnalysisResult({
          documentId: failedUpdate.documentId,
          result: {
            status: "COMPLETED",
            outputJsonPath: failedUpdate.outputPath,
            summary: failedUpdate.summary,
            imageBasePath: failedUpdate.imageBasePath,
          },
        }),
      ).rejects.toThrow("Document not found");
    });
  });
});
