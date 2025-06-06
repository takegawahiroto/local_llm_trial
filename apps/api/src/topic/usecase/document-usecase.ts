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
 * ファイル処理Port
 */
export interface FileProcessor {
  extractFileInfo(tempFilePath: string): Promise<{
    filename: string;
    fileSize: number;
    mimeType: string;
    pageCount?: number;
  }>;
}

/**
 * 外部ストレージPort
 */
export interface DocumentStorage {
  uploadDocument(tempFilePath: string, metadata: {
    topicId: TopicId;
    ownerId: UserId;
    filename: string;
  }): Promise<{
    filePath: string;
    uploadedAt: Date;
  }>;
  
  deleteDocument(filePath: string): Promise<void>;
}

/**
 * ドキュメント解析キューPort
 */
export interface DocumentAnalysisQueue {
  enqueue(documentId: DocumentId, filePath: string): Promise<void>;
}

/**
 * ドキュメント管理ユースケースエラー
 */
export const DocumentUseCaseError = defineCustomError("DocumentUseCaseError", {
  DocumentNotFound: true,
  TopicNotFound: true,
  ValidationError: true,
  FileUploadError: true,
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
  tempLocalFilePath: string; // アップロードされたファイルを格納した一時ローカルパス
};

/**
 * 解析結果更新用Union型
 */
export type AnalysisResultUpdate =
  | { documentId: DocumentId; status: "PROCESSING" }
  | { documentId: DocumentId; status: "COMPLETED"; outputPath: string; summary: string; title: string }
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
  private readonly fileProcessor: FileProcessor;
  private readonly documentStorage: DocumentStorage;
  private readonly analysisQueue: DocumentAnalysisQueue;

  constructor(
    transactionManager: TransactionManager,
    documentRepo: DocumentRepository,
    topicRepo: TopicRepository,
    fileProcessor: FileProcessor,
    documentStorage: DocumentStorage,
    analysisQueue: DocumentAnalysisQueue,
  ) {
    this.transactionManager = transactionManager;
    this.documentRepo = documentRepo;
    this.topicRepo = topicRepo;
    this.fileProcessor = fileProcessor;
    this.documentStorage = documentStorage;
    this.analysisQueue = analysisQueue;
  }

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    try {
      // 1. ファイル情報抽出
      const fileInfo = await this.fileProcessor.extractFileInfo(input.tempLocalFilePath);

      const document = await this.transactionManager.executeInTx(async (tx) => {
        // トピックの存在確認
        const topic = await this.topicRepo.findById(tx, input.topicId);
        if (!topic) {
          throw new DocumentUseCaseError(
            "Topic not found",
            DocumentUseCaseError.codes.TopicNotFound,
          );
        }

        // 2. 外部ストレージに保存
        const { filePath } = await this.documentStorage.uploadDocument(
          input.tempLocalFilePath,
          {
            topicId: input.topicId,
            ownerId: input.ownerId,
            filename: fileInfo.filename,
          }
        );

        // 3. ドメインモデル作成（検証含む）
        const document = DocumentModel.create({
          topicId: input.topicId as string,
          ownerId: input.ownerId as string,
          filename: fileInfo.filename,
          filePath: filePath,
          fileSize: fileInfo.fileSize,
          mimeType: fileInfo.mimeType as "application/pdf",
        });

        // 4. DB保存
        await this.documentRepo.save(tx, document);
        return document;
      });

      // 5. 解析キュー投入（非同期、失敗時は警告のみ）
      try {
        await this.analysisQueue.enqueue(document.id, document.filePath);
      } catch (queueError) {
        console.warn(`Failed to enqueue document analysis: ${document.id}`, queueError);
      }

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
              summary: update.summary,
              title: update.title,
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
        case DocumentDomainError.codes.FileSizeExceeded:
          return new DocumentUseCaseError(
            `File size exceeds the limit: ${err.message}`,
            DocumentUseCaseError.codes.ValidationError,
            { cause: err },
          );
        case DocumentDomainError.codes.UnsupportedFileType:
          return new DocumentUseCaseError(
            `Unsupported file type: ${err.message}`,
            DocumentUseCaseError.codes.ValidationError,
            { cause: err },
          );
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
