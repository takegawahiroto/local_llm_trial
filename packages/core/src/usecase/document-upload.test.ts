import { beforeEach, describe, expect, test } from "vitest";
import {
  createDocumentAnalysisQueuePorts,
  createDocumentManagementUseCase,
  createDocumentMetadataExtractorPorts,
  createDocumentStoragePorts,
  createDocumentUploadUseCase,
  createUserProfileUseCase,
} from "../deps.js";
import type { DocumentManagementUseCase } from "./document-manage.js";
import type { AnalysisResultUpdate, DocumentUploadUseCase } from "./document-upload.js";
import { createTempDir, createTestFile, setupDb } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("Document.UploadUseCase", () => {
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

  describe("DocumentUploadUseCase", () => {
    test("uploadDocument でドキュメントをアップロードできる", async () => {
      // ユーザーを作成
      const userId = await userUseCase.createUser({
        name: "田中太郎",
        roles: ["expert"],
      });

      const input = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCase.uploadDocument(input);

      expect(documentId).toBeDefined();
      expect(typeof documentId).toBe("string");
    });

    test("updateAnalysisResult で解析結果を更新できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "解析テストユーザー",
        roles: ["expert"],
      });

      const documentId = await documentUploadUseCase.uploadDocument({
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      });

      // 解析中に更新
      const processingUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "PROCESSING",
      };
      await documentUploadUseCase.updateAnalysisResult(processingUpdate);

      let updatedDocument = await documentManagementUseCase.getDocumentById(documentId, userId);
      expect(updatedDocument?.analysisResult?.status).toBe("PROCESSING");

      // 解析完了に更新
      const completedUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "COMPLETED",
        outputPath: "/storage/analysis/doc123/",
        summary: "Test document analysis summary",
        title: "Analyzed Test Document",
        imageBasePath: "test/images/doc123/",
      };
      await documentUploadUseCase.updateAnalysisResult(completedUpdate);

      updatedDocument = await documentManagementUseCase.getDocumentById(documentId, userId);
      expect(updatedDocument?.analysisResult?.status).toBe("COMPLETED");
      if (updatedDocument?.analysisResult?.status === "COMPLETED") {
        expect(updatedDocument?.analysisResult.outputPath).toBe("/storage/analysis/doc123/");
      }
    });

    test("updateAnalysisResult で解析失敗を記録できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      const documentId = await documentUploadUseCase.uploadDocument({
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      });

      // 解析失敗に更新
      const failedUpdate: AnalysisResultUpdate = {
        documentId: documentId,
        status: "FAILED",
        errorMessage: "PDF parsing failed due to corrupted file",
        retryCount: 1,
      };
      await documentUploadUseCase.updateAnalysisResult(failedUpdate);

      const updatedDocument = await documentManagementUseCase.getDocumentById(documentId, userId);
      expect(updatedDocument?.analysisResult?.status).toBe("FAILED");
      if (updatedDocument?.analysisResult?.status === "FAILED") {
        expect(updatedDocument?.analysisResult.errorMessage).toBe(
          "PDF parsing failed due to corrupted file",
        );
        expect(updatedDocument?.analysisResult.retryCount).toBe(1);
      }
    });

    test("ファイルサイズ制限を超過するとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "サイズテストユーザー",
        roles: ["expert"],
      });

      // 大きなテストファイルを作成（51MB超え）
      const largeContent = "x".repeat(51 * 1024 * 1024); // 51MB
      const largeTestFilePath = await createTestFile("test.pdf", largeContent);

      const oversizedInput = {
        ownerId: userId,
        tempLocalFilePath: largeTestFilePath,
      };

      await expect(documentUploadUseCase.uploadDocument(oversizedInput)).rejects.toThrow(
        "File size",
      );
    });

    test("サポートされていないファイル形式だとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "形式テストユーザー",
        roles: ["expert"],
      });

      // サポートされていないファイル形式でテストファイルを作成
      const textFilePath = await createTestFile("test.txt", "This is a text file");

      const unsupportedInput = {
        ownerId: userId,
        tempLocalFilePath: textFilePath,
      };

      await expect(documentUploadUseCase.uploadDocument(unsupportedInput)).rejects.toThrow(
        "Unsupported file type",
      );
    });

    test("存在しないドキュメントの解析結果を更新するとエラーになる", async () => {
      const failedUpdate = {
        documentId: "non-existent-document-id",
        status: "COMPLETED" as const,
        outputPath: "/test/output",
        summary: "テスト概要",
        title: "テストタイトル",
      };

      await expect(documentUploadUseCase.updateAnalysisResult(failedUpdate)).rejects.toThrow(
        "Document not found",
      );
    });
  });
});
