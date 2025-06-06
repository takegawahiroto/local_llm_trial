import { type TransactionManager } from "@api/shared";
import type { UserId } from "@api/user/domain/model";
import {
  type DocumentId,
  DocumentModel,
} from "../domain/document-model";
import { DocumentDomainError } from "../domain/error";
import type { DocumentRepository } from "../domain/repository";
import type { TopicId } from "../domain/topic-model";

import { DomainErrorMapper, createUseCaseError, CommonUseCaseErrorCodes } from "./shared-error-mapper";

/**
 * ドキュメント管理ユースケースエラー
 */
export const DocumentManagementUseCaseError = createUseCaseError("DocumentManagementUseCaseError", {
  DocumentNotFound: CommonUseCaseErrorCodes.DocumentNotFound,
  DatabaseError: CommonUseCaseErrorCodes.DatabaseError,
  InternalError: CommonUseCaseErrorCodes.InternalError,
});

export type DocumentManagementUseCaseError = InstanceType<typeof DocumentManagementUseCaseError>;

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
  private readonly errorMapper: DomainErrorMapper<DocumentManagementUseCaseError>;

  constructor(
    transactionManager: TransactionManager,
    documentRepo: DocumentRepository,
  ) {
    this.transactionManager = transactionManager;
    this.documentRepo = documentRepo;
    this.errorMapper = new DomainErrorMapper({
      useCaseErrorClass: DocumentManagementUseCaseError,
    });
  }

  async getDocumentById(documentId: DocumentId): Promise<DocumentDetail | null> {
    try {
      const document = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findById(tx, documentId);
      });
      return document;
    } catch (error) {
      throw this.errorMapper.mapError(error);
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
      throw this.errorMapper.mapError(error);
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
      throw this.errorMapper.mapError(error);
    }
  }

  async deleteDocumentById(documentId: DocumentId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingDocument = await this.documentRepo.findById(tx, documentId);
        if (!existingDocument) {
          throw new DocumentManagementUseCaseError(
            "Document not found",
            DocumentManagementUseCaseError.codes.DocumentNotFound,
          );
        }

        await this.documentRepo.delete(tx, documentId);
      });
    } catch (error) {
      throw this.errorMapper.mapError(error);
    }
  }

}