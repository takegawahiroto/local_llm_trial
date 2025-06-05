import { type TransactionManager, defineCustomError } from "@api/shared";
import type { UserId } from "@api/user/domain/model";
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
  localTempFilePath: string; // ローカル一時ファイルパス
};

/**
 * 解析結果更新用Union型
 */
export type AnalysisResultUpdate =
  | { documentId: DocumentId; status: "PROCESSING" }
  | { documentId: DocumentId; status: "COMPLETED"; outputPath: string }
  | { documentId: DocumentId; status: "FAILED"; errorMessage: string; retryCount?: number };

/**
 * ドキュメント詳細情報（DTO）
 */
export type DocumentDetail = Omit<DocumentModel, never>; // 全プロパティ公開

/**
 * ドキュメント一覧項目（DTO）
 */
export type DocumentSummary = Omit<DocumentDetail, "analysisResult" | "analyzedAt">;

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
  private readonly analysisQueue: DocumentAnalysisQueue;

  constructor(
    transactionManager: TransactionManager,
    documentRepo: DocumentRepository,
    topicRepo: TopicRepository,
    analysisQueue: DocumentAnalysisQueue,
  ) {
    this.transactionManager = transactionManager;
    this.documentRepo = documentRepo;
    this.topicRepo = topicRepo;
    this.analysisQueue = analysisQueue;
  }

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    try {
      const document = await this.transactionManager.executeInTx(async (tx) => {
        // トピックの存在確認
        const topic = await this.topicRepo.findById(tx, input.topicId);
        if (!topic) {
          throw new DocumentUseCaseError(
            "Topic not found",
            DocumentUseCaseError.codes.TopicNotFound,
          );
        }

        // ローカルファイルを検証し、S3などのストレージにアップロードする処理を追加

        const document = DocumentModel.create({
          topicId: input.topicId as string,
          ownerId: input.ownerId as string,
          filename: input.filename,
          filePath: input.filePath,
          fileSize: input.fileSize,
          mimeType: input.mimeType as "application/pdf",
        });

        await this.analysisQueue.enqueue(document.id, document.filePath); // enqueueが成功した場合のみ保存
        await this.documentRepo.save(tx, document);
        return document;
      });

      return document.id;
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async getDocumentById(documentId: DocumentId): Promise<DocumentDetail | null> {
    try {
      const document = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findById(tx, documentId);
      });
      return document; // DocumentModel は DocumentDetail と互換
    } catch (error) {
      throw this.mapError(error);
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
      throw this.mapError(error);
    }
  }

  async listDocumentsByOwner(ownerId: UserId): Promise<DocumentSummary[]> {
    try {
      const documents = await this.transactionManager.executeInTx(async (tx) => {
        return await this.documentRepo.findByOwnerId(tx, ownerId);
      });
      // analysisResult と analyzedAt を除外してDocumentSummaryに変換
      return documents.map((document) => {
        const { analysisResult, ...summary } = document;
        return summary;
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
