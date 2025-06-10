import { beforeEach, describe, expect, test } from "vitest";

import { DIContainer } from "@api/shared";
import { createTempDir, createTestPdfFile, setupPgLiteDb } from "@api/test-shared";

import { registerUserContext, userUseCase } from "@api/user";

import {
  documentUploadUseCase,
  documentManagementUseCase,
  registerDocumentContext,
  LocalDocumentStorage,
  type UploadDocumentInput,
  type AnalysisResultUpdate,
} from "..";

describe("Document.UploadUseCase", () => {
  let container: DIContainer;

  beforeEach(async () => {
    container = new DIContainer();

    await setupPgLiteDb(container);
    const tempDir = createTempDir();

    registerUserContext(container, { db: { type: "drizzlePg" } });
    registerDocumentContext(container, {
      db: { type: "drizzlePg" },
      storage: new LocalDocumentStorage(tempDir),
      analysisQueue: {
        enqueue: async () => {
          // モックのキュー処理
        },
      },
    });
  });

  describe("DocumentUploadUseCase", () => {
    test("uploadDocument でドキュメントをアップロードできる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

      // ユーザーを作成
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/test-document.pdf";
      createTestPdfFile(testFilePath);

      const input: UploadDocumentInput = {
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

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "解析テストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      createTestPdfFile("/tmp/test.pdf");

      const documentId = await documentUploadUseCaseInstance.uploadDocument({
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

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      createTestPdfFile("/tmp/test.pdf");

      const documentId = await documentUploadUseCaseInstance.uploadDocument({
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

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "サイズテストユーザー",
        roles: ["expert"],
      });

      // 大きなテストファイルを作成（51MB超え）
      const largeContent = "x".repeat(51 * 1024 * 1024); // 51MB
      createTestPdfFile("/tmp/test.pdf", largeContent);

      const oversizedInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      };

      await expect(documentUploadUseCaseInstance.uploadDocument(oversizedInput)).rejects.toThrow(
        "File size",
      );
    });

    test("サポートされていないファイル形式だとエラーになる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "形式テストユーザー",
        roles: ["expert"],
      });

      // サポートされていないファイル形式でテストファイルを作成
      createTestPdfFile("/tmp/test.txt", "This is a text file");

      const unsupportedInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.txt",
      };

      await expect(documentUploadUseCaseInstance.uploadDocument(unsupportedInput)).rejects.toThrow(
        "Unsupported file type",
      );
    });

    test("存在しないファイルパスでアップロードするとエラーになる", async () => {
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);

      // ユーザーを作成
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const input: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: "/tmp/non-existent-file.pdf",
      };

      await expect(documentUploadUseCaseInstance.uploadDocument(input)).rejects.toThrow();
    });
  });
});
