import { type TransactionManager, throwIfCustomError } from "@shared";
import {
  type DocumentAnalysisResult,
  DocumentId,
  DocumentModel,
  DocumentNotFoundError,
  type DocumentRepository,
} from "@/domain/document";
import { UserId } from "@/domain/user";
import type { DocumentAnalysisQueue, DocumentMetadataExtractor, DocumentStorage } from "./ports";

/**
 * ドキュメントアップロード用入力型
 */
export type UploadDocumentInput = {
  ownerId: string;
  tempLocalFilePath: string;
};

/**
 * 解析結果更新用Union型
 */
export type AnalysisResultUpdate =
  | { documentId: string; status: "PROCESSING" }
  | {
      documentId: string;
      status: "COMPLETED";
      outputPath: string;
      summary: string;
      title: string;
    }
  | { documentId: string; status: "FAILED"; errorMessage: string; retryCount?: number };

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
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly documentRepo: DocumentRepository,
    private readonly fileProcessor: DocumentMetadataExtractor,
    private readonly documentStorage: DocumentStorage,
    private readonly analysisQueue: DocumentAnalysisQueue,
  ) {}

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    try {
      // 1. ファイル情報抽出
      const fileInfo = await this.fileProcessor.extractFileInfo(input.tempLocalFilePath);

      // 2. 外部ストレージに保存
      const { filePath } = await this.documentStorage.uploadDocument(input.tempLocalFilePath, {
        ownerId: UserId.fromString(input.ownerId),
        filename: fileInfo.filename,
      });

      // 3. ドメインモデル作成（検証含む）
      const document = DocumentModel.create({
        ownerId: input.ownerId as string,
        filename: fileInfo.filename,
        filePath: filePath,
        fileSize: fileInfo.fileSize,
        mimeType: fileInfo.mimeType as "application/pdf",
      });

      // 4. DB保存
      await this.transactionManager.executeInTx(async (tx) => {
        await this.documentRepo.save(tx, document);
      });

      // 5. 解析キュー投入（非同期、失敗時は警告のみ）
      try {
        await this.analysisQueue.enqueue(document.id, document.filePath);
      } catch (queueError) {
        console.warn(`Failed to enqueue document analysis: ${document.id}`, queueError);
      }

      return document.id;
    } catch (error) {
      throwIfCustomError(error);
      // その他のエラーは一般的なErrorとしてスロー
      throw new Error("Failed to upload document", { cause: error });
    }
  }

  async updateAnalysisResult(update: AnalysisResultUpdate): Promise<void> {
    try {
      const existingDocument = await this.transactionManager.executeInTx(async (tx) => {
        return this.documentRepo.findById(tx, DocumentId.fromString(update.documentId));
      });
      if (!existingDocument) {
        throw new DocumentNotFoundError(`Document not found: ${update.documentId}`);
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

      const updatedDocument = DocumentModel.updateAnalysisResult(existingDocument, analysisResult);

      await this.transactionManager.executeInTx(async (tx) => {
        await this.documentRepo.save(tx, updatedDocument);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to update analysis result", { cause: error });
    }
  }
}
