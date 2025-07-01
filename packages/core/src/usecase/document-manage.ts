import { createLogger, type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
import {
  DocumentAccessDeniedError,
  type DocumentAnalysisResult,
  DocumentId,
  DocumentModel,
  DocumentNotFoundError,
  type DocumentRepository,
} from "../domain/document/index.js";
import { UserId } from "../domain/user/index.js";
import type { DocumentStorage, ImageStreamResult } from "./ports/document-storage.js";

const logger = createLogger("DocumentManagementUseCase");

/**
 * ドキュメント詳細情報（DTO）
 */
export type DocumentDetail = Omit<DocumentModel, never>;

/**
 * ドキュメント解析結果更新用入力データのzodスキーマ
 */
export const DocumentAnalysisUpdateSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  result: z.union([
    z.object({
      status: z.literal("COMPLETED"),
      summary: z.string().min(1, "Summary is required"),
      outputPath: z.string().min(1, "Output path is required"),
      imageBasePath: z.string().min(1, "Image base path is required"),
    }),
    z.object({
      status: z.literal("FAILED"),
      errorMessage: z.string(),
    }),
  ]),
});

/**
 * ドキュメント解析結果更新用入力データ
 */
export type DocumentAnalysisUpdateInput = z.infer<typeof DocumentAnalysisUpdateSchema>;

/**
 * ドキュメント解析結果
 */
export type DocumentAnalysisUpdate = z.infer<typeof DocumentAnalysisUpdateSchema>;

/**
 * ドキュメント管理ユースケース実装クラス
 */
export class DocumentManagementUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly documentRepo: DocumentRepository;
  private readonly documentStorage: DocumentStorage;

  constructor(deps: {
    transactionManager: TransactionManager;
    documentRepository: DocumentRepository;
    documentStorage: DocumentStorage;
  }) {
    this.transactionManager = deps.transactionManager;
    this.documentRepo = deps.documentRepository;
    this.documentStorage = deps.documentStorage;
  }

  async getDocumentById(documentId: string, requestUserId: string): Promise<DocumentDetail | null> {
    try {
      const doc = await this.transactionManager.executeInTx(async (tx) => {
        return this.documentRepo.findById(tx, DocumentId.fromString(documentId));
      });
      if (!doc) {
        return null;
      }

      // 所有者権限チェック
      if (doc.ownerId !== requestUserId) {
        throw new DocumentAccessDeniedError(`Access denied for document: ${documentId}`);
      }

      const document = doc;
      return document;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get document", { cause: error });
    }
  }

  async listDocumentsByOwner(ownerId: string): Promise<DocumentDetail[]> {
    try {
      const documents = await this.transactionManager.executeInTx(async (tx) => {
        return this.documentRepo.findByOwnerId(tx, UserId.fromString(ownerId));
      });
      return documents;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to list documents by owner", { cause: error });
    }
  }

  async deleteDocumentById(documentId: string, requestUserId: string): Promise<void> {
    try {
      const existingDocument = await this.transactionManager.executeInTx(async (tx) => {
        return this.documentRepo.findById(tx, DocumentId.fromString(documentId));
      });
      if (!existingDocument) {
        throw new DocumentNotFoundError(`Document not found: ${documentId}`);
      }

      // 所有者権限チェック
      if (existingDocument.ownerId !== requestUserId) {
        throw new DocumentAccessDeniedError(`Access denied for document: ${documentId}`);
      }

      await this.transactionManager.executeInTx(async (tx) => {
        await this.documentRepo.delete(tx, DocumentId.fromString(documentId));
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete document", { cause: error });
    }
  }

  async getDocumentImage(
    documentId: string,
    imagePath: string,
    userId: string,
    clientETag?: string,
  ): Promise<ImageStreamResult | null> {
    try {
      const document = await this.getDocumentById(documentId, userId);
      if (!document) {
        throw new DocumentNotFoundError(`Document not found: ${documentId}`);
      }

      return await this.documentStorage.getImageStream(documentId, imagePath, clientETag);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get document image", { cause: error });
    }
  }

  async updateAnalysisResult(update: DocumentAnalysisUpdateInput): Promise<void> {
    try {
      const existingDocument = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findById(tx, DocumentId.fromString(update.documentId));
      });
      if (!existingDocument) {
        throw new DocumentNotFoundError(`Document not found: ${update.documentId}`);
      }

      let analysisResult: DocumentAnalysisResult;

      switch (update.result.status) {
        case "COMPLETED":
          analysisResult = {
            status: "COMPLETED",
            outputPath: update.result.outputPath,
            summary: update.result.summary,
            imageBasePath: update.result.imageBasePath,
          };
          break;
        case "FAILED":
          analysisResult = {
            status: "FAILED",
            errorMessage: update.result.errorMessage,
          };
          break;
      }

      const updatedDocument = DocumentModel.updateAnalysisResult(existingDocument, analysisResult);
      logger.debug("Updating analysis result for document:", {
        context: {
          documentId: update.documentId,
          status: update.result.status,
        },
      });

      await this.transactionManager.executeInTx(async (tx) => {
        await this.documentRepo.save(tx, updatedDocument);
      });
    } catch (error) {
      logger.error("Failed to update analysis result", { error });
      throwIfCustomError(error);
      throw new Error("Failed to update analysis result", { cause: error });
    }
  }
}
