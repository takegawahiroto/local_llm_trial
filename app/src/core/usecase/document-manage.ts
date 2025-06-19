import { type TransactionManager, throwIfCustomError } from "@shared";
import {
  DocumentAccessDeniedError,
  DocumentId,
  type DocumentModel,
  DocumentNotFoundError,
  type DocumentRepository,
} from "@/domain/document";
import { UserId } from "@/domain/user";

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
  getDocumentById: (documentId: string, requestUserId: string) => Promise<DocumentDetail | null>;

  /**
   * 指定された所有者のドキュメント一覧を取得
   */
  listDocumentsByOwner: (ownerId: string) => Promise<DocumentDetail[]>;

  /**
   * ドキュメントを削除
   */
  deleteDocumentById: (documentId: string, requestUserId: string) => Promise<void>;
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
}
