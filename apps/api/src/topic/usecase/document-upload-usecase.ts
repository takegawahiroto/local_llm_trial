import { type TransactionManager } from "@api/shared";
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

import { DomainErrorMapper, createUseCaseError, CommonUseCaseErrorCodes } from "./shared-error-mapper";

/**
 * ドキュメントアップロードユースケースエラー
 */
export const DocumentUploadUseCaseError = createUseCaseError("DocumentUploadUseCaseError", {
  TopicNotFound: CommonUseCaseErrorCodes.TopicNotFound,
  ValidationError: CommonUseCaseErrorCodes.ValidationError,
  FileUploadError: CommonUseCaseErrorCodes.FileUploadError,
  DatabaseError: CommonUseCaseErrorCodes.DatabaseError,
  InternalError: CommonUseCaseErrorCodes.InternalError,
});

export type DocumentUploadUseCaseError = InstanceType<typeof DocumentUploadUseCaseError>;

/**
 * ドキュメントアップロード用入力型
 */
export type UploadDocumentInput = {
  topicId: TopicId;
  ownerId: UserId;
  tempLocalFilePath: string;
};

/**
 * 解析結果更新用Union型
 */
export type AnalysisResultUpdate =
  | { documentId: DocumentId; status: "PROCESSING" }
  | { documentId: DocumentId; status: "COMPLETED"; outputPath: string; summary: string; title: string }
  | { documentId: DocumentId; status: "FAILED"; errorMessage: string; retryCount?: number };

/**
 * ドキュメントアップロードユースケースインターフェース
 */
export interface DocumentUploadUseCase {
  /**
   * ドキュメントをアップロード
   */
  uploadDocument: (input: UploadDocumentInput) => Promise<DocumentId>;

  /**
   * 解析結果を更新
   */
  updateAnalysisResult: (update: AnalysisResultUpdate) => Promise<void>;
}

/**
 * ドキュメントアップロードユースケース実装クラス
 */
export class DocumentUploadUseCaseImpl implements DocumentUploadUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly documentRepo: DocumentRepository;
  private readonly topicRepo: TopicRepository;
  private readonly fileProcessor: FileProcessor;
  private readonly documentStorage: DocumentStorage;
  private readonly analysisQueue: DocumentAnalysisQueue;
  private readonly errorMapper: DomainErrorMapper<DocumentUploadUseCaseError>;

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
    this.errorMapper = new DomainErrorMapper({
      useCaseErrorClass: DocumentUploadUseCaseError,
    });
  }

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    try {
      // 1. ファイル情報抽出
      const fileInfo = await this.fileProcessor.extractFileInfo(input.tempLocalFilePath);

      const document = await this.transactionManager.executeInTx(async (tx) => {
        // トピックの存在確認
        const topic = await this.topicRepo.findById(tx, input.topicId);
        if (!topic) {
          throw new DocumentUploadUseCaseError(
            "Topic not found",
            DocumentUploadUseCaseError.codes.TopicNotFound,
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
      throw this.errorMapper.mapError(error);
    }
  }

  async updateAnalysisResult(update: AnalysisResultUpdate): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingDocument = await this.documentRepo.findById(tx, update.documentId);
        if (!existingDocument) {
          throw new DocumentUploadUseCaseError(
            "Document not found",
            DocumentUploadUseCaseError.codes.InternalError,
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
      throw this.errorMapper.mapError(error);
    }
  }

}