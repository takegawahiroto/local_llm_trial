import { throwIfCustomError, type TransactionManager } from "@core/shared";
import type { UserId } from "@core/user/domain/model";
import type { DocumentId, DocumentModel } from "../domain/document-model";
import type { DocumentRepository } from "../domain/repository";
import { DocumentNotFoundError, DocumentAccessDeniedError } from "../errors";

/**
 * ドキュメント詳細情報（DTO）
 */
export type DocumentDetail = Omit<DocumentModel, never>;

/**
 * ドキュメント管理ユースケースインターフェース
 */
export interface DocumentManagementUseCase {
  /**
   * 指定されたIDのドキュメントを取得
   */
  getDocumentById: (documentId: DocumentId, requestUserId: UserId) => Promise<DocumentDetail | null>;

  /**
   * 指定された所有者のドキュメント一覧を取得
   */
  listDocumentsByOwner: (ownerId: UserId) => Promise<DocumentDetail[]>;

  /**
   * ドキュメントを削除
   */
  deleteDocumentById: (documentId: DocumentId, requestUserId: UserId) => Promise<void>;
}

/**
 * ドキュメント管理ユースケース実装クラス
 */
export class DocumentManagementUseCaseImpl implements DocumentManagementUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly documentRepo: DocumentRepository;

  constructor(transactionManager: TransactionManager, documentRepo: DocumentRepository) {
    this.transactionManager = transactionManager;
    this.documentRepo = documentRepo;
  }

  async getDocumentById(documentId: DocumentId, requestUserId: UserId): Promise<DocumentDetail | null> {
    try {
      const document = await this.transactionManager.executeInTx(async (tx) => {
        const doc = await this.documentRepo.findById(tx, documentId);
        if (!doc) {
          return null;
        }
        
        // 所有者権限チェック
        if (doc.ownerId !== requestUserId) {
          throw new DocumentAccessDeniedError(`Access denied for document: ${documentId}`);
        }
        
        return doc;
      });
      return document;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get document", { cause: error });
    }
  }

  async listDocumentsByOwner(ownerId: UserId): Promise<DocumentDetail[]> {
    try {
      const documents = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findByOwnerId(tx, ownerId);
      });
      return documents.map((document) => {
        const { analysisResult, ...summary } = document;
        return summary;
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to list documents by owner", { cause: error });
    }
  }

  async deleteDocumentById(documentId: DocumentId, requestUserId: UserId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingDocument = await this.documentRepo.findById(tx, documentId);
        if (!existingDocument) {
          throw new DocumentNotFoundError(`Document not found: ${documentId}`);
        }

        // 所有者権限チェック
        if (existingDocument.ownerId !== requestUserId) {
          throw new DocumentAccessDeniedError(`Access denied for document: ${documentId}`);
        }

        await this.documentRepo.delete(tx, documentId);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete document", { cause: error });
    }
  }
}
