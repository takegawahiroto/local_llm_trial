import { type TransactionManager, defineCustomError } from "../../shared";
import type { UserId } from "../../user/domain/model";
import {
  type DocumentAnalysisResult,
  type DocumentId,
  DocumentModel,
} from "../domain/document-model";
import { DocumentDomainError, TopicDomainError } from "../domain/error";
import type { DocumentRepository, TopicRepository } from "../domain/repository";
import type { TopicId } from "../domain/topic-model";

/**
 * ドキュメント管理ユースケースエラー
 */
export const DocumentUseCaseError = defineCustomError("DocumentUseCaseError", {
  DocumentNotFound: true,
  TopicNotFound: true,
  ValidationError: true,
  FileSizeExceeded: true,
  UnsupportedFileType: true,
  FileUploadError: true,
  AnalysisQueueError: true,
  DatabaseError: true,
  InternalError: true,
} as const);

export type DocumentUseCaseError = InstanceType<typeof DocumentUseCaseError>;

/**
 * ドキュメントアップロード用入力型
 */
export type UploadDocumentInput = {
  topicId: TopicId;
  ownerId: UserId;
  filename: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
};

/**
 * 解析結果更新用Union型
 */
export type AnalysisResultUpdate =
  | { documentId: DocumentId; status: "PROCESSING" }
  | { documentId: DocumentId; status: "COMPLETED"; outputPath: string }
  | { documentId: DocumentId; status: "FAILED"; errorMessage: string; retryCount?: number };

/**
 * ドキュメント解析キューインターフェース
 */
export interface DocumentAnalysisQueue {
  enqueue: (documentId: DocumentId, filePath: string) => Promise<void>;
}

/**
 * 解析結果通知インターフェース
 */
export interface AnalysisResultNotifier {
  onAnalysisCompleted: (documentId: DocumentId, outputPath: string) => Promise<void>;
  onAnalysisFailed: (documentId: DocumentId, errorMessage: string) => Promise<void>;
}

/**
 * ドキュメント管理ユースケースインターフェース
 */
export interface DocumentUseCase {
  /**
   * ドキュメントをアップロード
   */
  uploadDocument: (input: UploadDocumentInput) => Promise<DocumentId>;

  /**
   * 指定されたIDのドキュメントを取得
   */
  getDocumentById: (documentId: DocumentId) => Promise<DocumentModel | null>;

  /**
   * 指定されたトピックのドキュメント一覧を取得
   */
  listDocumentsByTopic: (topicId: TopicId) => Promise<DocumentModel[]>;

  /**
   * 指定された所有者のドキュメント一覧を取得
   */
  listDocumentsByOwner: (ownerId: UserId) => Promise<DocumentModel[]>;

  /**
   * ドキュメントを削除
   */
  deleteDocumentById: (documentId: DocumentId) => Promise<void>;

  /**
   * 解析結果を更新
   */
  updateAnalysisResult: (update: AnalysisResultUpdate) => Promise<void>;
}

/**
 * ドキュメント管理ユースケース実装クラス
 */
export class DocumentUseCaseImpl implements DocumentUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly documentRepo: DocumentRepository;
  private readonly topicRepo: TopicRepository;
  private readonly analysisQueue?: DocumentAnalysisQueue;

  constructor(
    transactionManager: TransactionManager,
    documentRepo: DocumentRepository,
    topicRepo: TopicRepository,
    analysisQueue?: DocumentAnalysisQueue,
  ) {
    this.transactionManager = transactionManager;
    this.documentRepo = documentRepo;
    this.topicRepo = topicRepo;
    this.analysisQueue = analysisQueue;
  }

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    try {
      // バリデーション
      DocumentModel.validateFileSize(input.fileSize);
      DocumentModel.validateMimeType(input.mimeType);

      const document = await this.transactionManager.executeInTx(async (tx) => {
        // トピックの存在確認
        const topic = await this.topicRepo.findById(tx, input.topicId);
        if (!topic) {
          throw new DocumentUseCaseError(
            "Topic not found",
            DocumentUseCaseError.codes.TopicNotFound,
          );
        }

        const document = DocumentModel.create({
          topicId: input.topicId as string,
          ownerId: input.ownerId as string,
          filename: input.filename,
          filePath: input.filePath,
          fileSize: input.fileSize,
          mimeType: input.mimeType as "application/pdf",
        });

        await this.documentRepo.save(tx, document);
        return document;
      });

      // 解析キューに投入（非同期）
      if (this.analysisQueue) {
        try {
          await this.analysisQueue.enqueue(document.id, document.filePath);
        } catch (error) {
          // キューへの投入失敗は警告レベル（ドキュメント自体は作成済み）
          console.warn(`Failed to enqueue document ${document.id} for analysis:`, error);
        }
      }

      return document.id;
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async getDocumentById(documentId: DocumentId): Promise<DocumentModel | null> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findById(tx, documentId);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async listDocumentsByTopic(topicId: TopicId): Promise<DocumentModel[]> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findByTopicId(tx, topicId);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async listDocumentsByOwner(ownerId: UserId): Promise<DocumentModel[]> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findByOwnerId(tx, ownerId);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async deleteDocumentById(documentId: DocumentId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingDocument = await this.documentRepo.findById(tx, documentId);
        if (!existingDocument) {
          throw new DocumentUseCaseError(
            "Document not found",
            DocumentUseCaseError.codes.DocumentNotFound,
          );
        }

        await this.documentRepo.delete(tx, documentId);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async updateAnalysisResult(update: AnalysisResultUpdate): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingDocument = await this.documentRepo.findById(tx, update.documentId);
        if (!existingDocument) {
          throw new DocumentUseCaseError(
            "Document not found",
            DocumentUseCaseError.codes.DocumentNotFound,
          );
        }

        let analysisResult: DocumentAnalysisResult;

        switch (update.status) {
          case "PROCESSING":
            analysisResult = { status: "PROCESSING" };
            break;
          case "COMPLETED":
            analysisResult = {
              status: "COMPLETED",
              outputPath: update.outputPath,
            };
            break;
          case "FAILED":
            analysisResult = {
              status: "FAILED",
              errorMessage: update.errorMessage,
              retryCount: update.retryCount,
            };
            break;
        }

        const updatedDocument = DocumentModel.updateAnalysisResult(
          existingDocument,
          analysisResult,
        );

        await this.documentRepo.save(tx, updatedDocument);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  private mapError(err: unknown): DocumentUseCaseError {
    if (err instanceof DocumentUseCaseError) {
      return err;
    }

    if (err instanceof DocumentDomainError) {
      switch (err.code) {
        case DocumentDomainError.codes.ModelValidationError:
          return new DocumentUseCaseError(
            "Invalid document data",
            DocumentUseCaseError.codes.ValidationError,
            { cause: err },
          );
        case DocumentDomainError.codes.DocumentNotFound:
          return new DocumentUseCaseError(
            "Document not found",
            DocumentUseCaseError.codes.DocumentNotFound,
            { cause: err },
          );
        case DocumentDomainError.codes.FileSizeExceeded:
          return new DocumentUseCaseError(
            "File size exceeds limit",
            DocumentUseCaseError.codes.FileSizeExceeded,
            { cause: err },
          );
        case DocumentDomainError.codes.UnsupportedFileType:
          return new DocumentUseCaseError(
            "Unsupported file type",
            DocumentUseCaseError.codes.UnsupportedFileType,
            { cause: err },
          );
        case DocumentDomainError.codes.DatabaseError:
          return new DocumentUseCaseError(
            "Database operation failed",
            DocumentUseCaseError.codes.DatabaseError,
            { cause: err },
          );
        default:
          return new DocumentUseCaseError(
            "Domain error occurred",
            DocumentUseCaseError.codes.InternalError,
            { cause: err },
          );
      }
    }

    if (err instanceof TopicDomainError) {
      switch (err.code) {
        case TopicDomainError.codes.TopicNotFound:
          return new DocumentUseCaseError(
            "Related topic not found",
            DocumentUseCaseError.codes.TopicNotFound,
            { cause: err },
          );
        default:
          return new DocumentUseCaseError(
            "Topic domain error occurred",
            DocumentUseCaseError.codes.InternalError,
            { cause: err },
          );
      }
    }

    return new DocumentUseCaseError(
      "An unexpected error occurred",
      DocumentUseCaseError.codes.InternalError,
      { cause: err },
    );
  }
}
