import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import {
  DocumentAccessDeniedError,
  DocumentId,
  type DocumentModel,
  DocumentNotFoundError,
  type DocumentRepository,
} from "../domain/document/index.js";
import { UserId } from "../domain/user/index.js";
import type { DocumentStorage, ImageStreamResult } from "./ports/document-storage.js";

/**
 * ドキュメント詳細情報（DTO）
 */
export type DocumentDetail = Omit<DocumentModel, never>;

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
      return documents.map((document) => {
        const { analysisResult: _, ...summary } = document;
        return summary;
      });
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
}
