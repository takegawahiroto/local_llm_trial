import type { TransactionManager } from "@api/shared";
import type { UserId } from "@api/user/domain/model";
import type { DocumentId, DocumentModel } from "../domain/document-model";
import type { DocumentRepository } from "../domain/repository";
import type { TopicId } from "../domain/topic-model";
import { DocumentNotFoundError } from "../errors";

/**
 * ドキュメント詳細情報（DTO）
 */
export type DocumentDetail = Omit<DocumentModel, never>;

/**
 * ドキュメント一覧項目（DTO）
 */
export type DocumentSummary = Omit<DocumentDetail, "analysisResult" | "analyzedAt">;

/**
 * ドキュメント管理ユースケースインターフェース
 */
export interface DocumentManagementUseCase {
  /**
   * 指定されたIDのドキュメントを取得
   */
  getDocumentById: (documentId: DocumentId) => Promise<DocumentDetail | null>;

  /**
   * 指定されたトピックのドキュメント一覧を取得
   */
  listDocumentsByTopic: (topicId: TopicId) => Promise<DocumentSummary[]>;

  /**
   * 指定された所有者のドキュメント一覧を取得
   */
  listDocumentsByOwner: (ownerId: UserId) => Promise<DocumentSummary[]>;

  /**
   * ドキュメントを削除
   */
  deleteDocumentById: (documentId: DocumentId) => Promise<void>;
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

  async getDocumentById(documentId: DocumentId): Promise<DocumentDetail | null> {
    try {
      const document = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findById(tx, documentId);
      });
      return document;
    } catch (error) {
      throw new Error("Failed to get document", { cause: error });
    }
  }

  async listDocumentsByTopic(topicId: TopicId): Promise<DocumentSummary[]> {
    try {
      const documents = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findByTopicId(tx, topicId);
      });
      return documents.map((document) => {
        const { analysisResult, ...summary } = document;
        return summary;
      });
    } catch (error) {
      throw new Error("Failed to list documents by topic", { cause: error });
    }
  }

  async listDocumentsByOwner(ownerId: UserId): Promise<DocumentSummary[]> {
    try {
      const documents = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findByOwnerId(tx, ownerId);
      });
      return documents.map((document) => {
        const { analysisResult, ...summary } = document;
        return summary;
      });
    } catch (error) {
      throw new Error("Failed to list documents by owner", { cause: error });
    }
  }

  async deleteDocumentById(documentId: DocumentId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingDocument = await this.documentRepo.findById(tx, documentId);
        if (!existingDocument) {
          throw new DocumentNotFoundError(`Document not found: ${documentId}`);
        }

        await this.documentRepo.delete(tx, documentId);
      });
    } catch (error) {
      // 個別にハンドリングが必要なエラーはそのまま再スロー
      if (error instanceof DocumentNotFoundError) {
        throw error;
      }
      // その他のエラーは一般的なErrorとしてスロー
      throw new Error("Failed to delete document", { cause: error });
    }
  }
}
