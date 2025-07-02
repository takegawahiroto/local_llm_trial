import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentId } from "../domain/document/index.js";
import { UserId } from "../domain/user/index.js";
import {
  deleteDocumentById,
  getDocumentById,
  getDocumentImage,
  listDocumentsByOwner,
  updateAnalysisResult,
  uploadDocument,
} from "./document.js";
import {
  createMockAnalysisQueue,
  createMockDocumentRepository,
  createMockDocumentStorage,
  createMockMetadataExtractor,
  createMockTransactionManager,
  expectRepositoryError,
  expectZodValidationError,
} from "./utils-test.js";

describe("document usecase", () => {
  const deps = {
    transactionManager: createMockTransactionManager(),
    documentRepository: createMockDocumentRepository(),
    documentStorage: createMockDocumentStorage(),
    documentMetadataExtractor: createMockMetadataExtractor(),
    documentAnalysisQueue: createMockAnalysisQueue(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    deps.transactionManager.executeInTx.mockImplementation((callback) => callback());
  });

  describe("getDocumentById", () => {
    it("正常にドキュメントを取得できる", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-123",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);

      const result = await getDocumentById({
        input: { documentId: "doc-123", requestUserId: "user-123" },
        ...deps,
      });

      expect(result).toEqual(mockDocument);
      expect(deps.documentRepository.findById).toHaveBeenCalledWith(
        undefined,
        DocumentId.fromString("doc-123"),
      );
    });

    it("ドキュメントが存在しない場合はnullを返す", async () => {
      deps.documentRepository.findById.mockResolvedValue(null);

      const result = await getDocumentById({
        input: { documentId: "doc-123", requestUserId: "user-123" },
        ...deps,
      });

      expect(result).toBeNull();
    });

    it("所有者でない場合はアクセス拒否エラーを投げる", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-456",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);

      await expect(
        getDocumentById({
          input: { documentId: "doc-123", requestUserId: "user-123" },
          ...deps,
        }),
      ).rejects.toThrow("Access denied for document: doc-123");
    });

    it("リポジトリエラーをハンドリングする", async () => {
      deps.documentRepository.findById.mockImplementation(() =>
        Promise.reject(new Error("Repository error")),
      );

      try {
        await getDocumentById({
          input: { documentId: "doc-123", requestUserId: "user-123" },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectRepositoryError(error, "Repository error");
      }
    });
  });

  describe("listDocumentsByOwner", () => {
    it("正常に所有者のドキュメント一覧を取得できる", async () => {
      const mockDocuments = [
        {
          id: DocumentId.fromString("doc-1"),
          ownerId: "user-123",
          title: "Document 1",
          filename: "doc1.pdf",
          filePath: "documents/doc1.pdf",
          fileSize: 1024,
          mimeType: "application/pdf" as const,
          analysisResult: { status: "PENDING" as const },
        },
        {
          id: DocumentId.fromString("doc-2"),
          ownerId: "user-123",
          title: "Document 2",
          filename: "doc2.pdf",
          filePath: "documents/doc2.pdf",
          fileSize: 2048,
          mimeType: "application/pdf" as const,
          analysisResult: { status: "COMPLETED" as const },
        },
      ];

      deps.documentRepository.findByOwnerId.mockResolvedValue(mockDocuments);

      const result = await listDocumentsByOwner({
        input: { ownerId: "user-123" },
        ...deps,
      });

      expect(result).toEqual(mockDocuments);
      expect(deps.documentRepository.findByOwnerId).toHaveBeenCalledWith(
        undefined,
        UserId.fromString("user-123"),
      );
    });

    it("リポジトリエラーをハンドリングする", async () => {
      deps.documentRepository.findByOwnerId.mockImplementation(() =>
        Promise.reject(new Error("Repository error")),
      );

      try {
        await listDocumentsByOwner({
          input: { ownerId: "user-123" },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectRepositoryError(error, "Repository error");
      }
    });
  });

  describe("deleteDocumentById", () => {
    it("正常にドキュメントを削除できる", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-123",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);

      await deleteDocumentById({
        input: { documentId: "doc-123", requestUserId: "user-123" },
        ...deps,
      });

      expect(deps.documentRepository.findById).toHaveBeenCalledWith(
        undefined,
        DocumentId.fromString("doc-123"),
      );
      expect(deps.documentRepository.delete).toHaveBeenCalledWith(
        undefined,
        DocumentId.fromString("doc-123"),
      );
    });

    it("存在しないドキュメント削除時にエラーを投げる", async () => {
      deps.documentRepository.findById.mockResolvedValue(null);

      await expect(
        deleteDocumentById({
          input: { documentId: "doc-123", requestUserId: "user-123" },
          ...deps,
        }),
      ).rejects.toThrow("Document not found: doc-123");
    });

    it("所有者でない場合はアクセス拒否エラーを投げる", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-456",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);

      await expect(
        deleteDocumentById({
          input: { documentId: "doc-123", requestUserId: "user-123" },
          ...deps,
        }),
      ).rejects.toThrow("Access denied for document: doc-123");
    });
  });

  describe("getDocumentImage", () => {
    it("正常にドキュメント画像を取得できる", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-123",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };
      const mockImageResult = {
        stream: new ReadableStream(),
        etag: "etag-123",
        contentLength: 500,
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);
      deps.documentStorage.getImageStream.mockResolvedValue(mockImageResult);

      const result = await getDocumentImage({
        input: {
          documentId: "doc-123",
          imagePath: "images/page1.png",
          userId: "user-123",
          clientETag: "old-etag",
        },
        ...deps,
      });

      expect(result).toEqual(mockImageResult);
      expect(deps.documentStorage.getImageStream).toHaveBeenCalledWith(
        "doc-123",
        "images/page1.png",
        "old-etag",
      );
    });
  });

  describe("updateAnalysisResult", () => {
    it("正常に解析結果を更新できる（完了状態）", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-123",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);

      await updateAnalysisResult({
        input: {
          documentId: "doc-123",
          result: {
            status: "COMPLETED",
            summary: "Document analysis completed",
            outputJsonPath: "output/doc-123.json",
            imageBasePath: "images/doc-123/",
          },
        },
        ...deps,
      });

      expect(deps.documentRepository.findById).toHaveBeenCalledWith(
        undefined,
        DocumentId.fromString("doc-123"),
      );
      expect(deps.documentRepository.save).toHaveBeenCalled();
    });

    it("正常に解析結果を更新できる（失敗状態）", async () => {
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-123",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "PENDING" as const },
      };

      deps.documentRepository.findById.mockResolvedValue(mockDocument);

      await updateAnalysisResult({
        input: {
          documentId: "doc-123",
          result: {
            status: "FAILED",
            errorMessage: "Analysis failed due to corrupted file",
          },
        },
        ...deps,
      });

      expect(deps.documentRepository.findById).toHaveBeenCalledWith(
        undefined,
        DocumentId.fromString("doc-123"),
      );
      expect(deps.documentRepository.save).toHaveBeenCalled();
    });

    it("存在しないドキュメントの解析結果更新時にエラーを投げる", async () => {
      deps.documentRepository.findById.mockResolvedValue(null);

      await expect(
        updateAnalysisResult({
          input: {
            documentId: "doc-123",
            result: {
              status: "COMPLETED",
              summary: "Document analysis completed",
              outputJsonPath: "output/doc-123.json",
              imageBasePath: "images/doc-123/",
            },
          },
          ...deps,
        }),
      ).rejects.toThrow("Document not found: doc-123");
    });

    it("バリデーションエラー - documentIdが空文字", async () => {
      try {
        await updateAnalysisResult({
          input: {
            documentId: "",
            result: {
              status: "COMPLETED",
              summary: "Document analysis completed",
              outputJsonPath: "output/doc-123.json",
              imageBasePath: "images/doc-123/",
            },
          },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectZodValidationError(error, "Document ID is required");
      }
    });

    it("バリデーションエラー - 完了状態でsummaryが空文字", async () => {
      try {
        await updateAnalysisResult({
          input: {
            documentId: "doc-123",
            result: {
              status: "COMPLETED",
              summary: "",
              outputJsonPath: "output/doc-123.json",
              imageBasePath: "images/doc-123/",
            },
          },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectZodValidationError(error, "Summary is required");
      }
    });
  });

  describe("uploadDocument", () => {
    it("正常にドキュメントをアップロードできる", async () => {
      const mockFileInfo = {
        filename: "test-document.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      };
      const mockUploadResult = {
        filePath: "documents/doc-123/test-document.pdf",
      };

      deps.documentMetadataExtractor.extractFileInfo.mockResolvedValue(mockFileInfo);
      deps.documentStorage.uploadDocument.mockResolvedValue(mockUploadResult);

      const result = await uploadDocument({
        input: {
          ownerId: "user-123",
          title: "Test Document",
          tempLocalFilePath: "/tmp/test-document.pdf",
        },
        ...deps,
      });

      expect(typeof result).toBe("string");
      expect(result).toBeTruthy();
      expect(deps.documentMetadataExtractor.extractFileInfo).toHaveBeenCalledWith(
        "/tmp/test-document.pdf",
      );
      expect(deps.documentStorage.uploadDocument).toHaveBeenCalled();
      expect(deps.documentAnalysisQueue.enqueue).toHaveBeenCalled();
      expect(deps.documentRepository.save).toHaveBeenCalled();
    });

    it("メタデータ抽出エラーをハンドリングする", async () => {
      deps.documentMetadataExtractor.extractFileInfo.mockImplementation(() =>
        Promise.reject(new Error("File read error")),
      );

      try {
        await uploadDocument({
          input: {
            ownerId: "user-123",
            title: "Test Document",
            tempLocalFilePath: "/tmp/test-document.pdf",
          },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectRepositoryError(error, "File read error");
      }
    });

    it("ストレージアップロードエラーをハンドリングする", async () => {
      const mockFileInfo = {
        filename: "test-document.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      };

      deps.documentMetadataExtractor.extractFileInfo.mockResolvedValue(mockFileInfo);
      deps.documentStorage.uploadDocument.mockImplementation(() =>
        Promise.reject(new Error("Storage error")),
      );

      try {
        await uploadDocument({
          input: {
            ownerId: "user-123",
            title: "Test Document",
            tempLocalFilePath: "/tmp/test-document.pdf",
          },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectRepositoryError(error, "Storage error");
      }
    });
  });
});
