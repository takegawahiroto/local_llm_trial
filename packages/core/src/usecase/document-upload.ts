import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
import { DocumentId, DocumentModel, type DocumentRepository } from "../domain/document/index.js";
import { UserId } from "../domain/user/index.js";
import type {
  DocumentAnalysisQueue,
  DocumentMetadataExtractor,
  DocumentStorage,
} from "./ports/index.js";

/**
 * ドキュメントアップロード用入力データのzodスキーマ
 */
export const UploadDocumentInputSchema = z.object({
  ownerId: z.string().min(1, "Owner ID is required"),
  title: z.string().min(1, "Title is required"),
  tempLocalFilePath: z.string().min(1, "File path is required"),
});

/**
 * ドキュメントアップロード用入力型
 */
export type UploadDocumentInput = z.infer<typeof UploadDocumentInputSchema>;

/**
 * ドキュメントアップロードユースケース実装クラス
 */
export class DocumentUploadUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly documentRepo: DocumentRepository;
  private readonly metadataExtractor: DocumentMetadataExtractor;
  private readonly documentStorage: DocumentStorage;
  private readonly analysisQueue: DocumentAnalysisQueue;
  constructor(deps: {
    transactionManager: TransactionManager;
    documentRepository: DocumentRepository;
    metadataExtractor: DocumentMetadataExtractor;
    documentStorage: DocumentStorage;
    analysisQueue: DocumentAnalysisQueue;
  }) {
    this.transactionManager = deps.transactionManager;
    this.documentRepo = deps.documentRepository;
    this.metadataExtractor = deps.metadataExtractor;
    this.documentStorage = deps.documentStorage;
    this.analysisQueue = deps.analysisQueue;
  }

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    try {
      // 1. ファイル情報抽出
      const fileInfo = await this.metadataExtractor.extractFileInfo(input.tempLocalFilePath);

      // 2. 外部ストレージに保存
      const documentId = DocumentId.create();
      const { filePath } = await this.documentStorage.uploadDocument(input.tempLocalFilePath, {
        ownerId: UserId.fromString(input.ownerId),
        documentId,
        filename: fileInfo.filename,
      });

      // 3. ドメインモデル作成（検証含む）
      const document = DocumentModel.fromObject({
        id: documentId,
        ownerId: input.ownerId as string,
        title: input.title,
        filename: fileInfo.filename,
        filePath: filePath,
        fileSize: fileInfo.fileSize,
        mimeType: fileInfo.mimeType as "application/pdf",
        analysisResult: { status: "PENDING" },
      });

      // 4. 解析キュー投入
      await this.analysisQueue.enqueue(document.id, document.filePath);

      // 5. DB保存
      await this.transactionManager.executeInTx(async (tx) => {
        await this.documentRepo.save(tx, document);
      });

      return document.id;
    } catch (error) {
      throwIfCustomError(error);
      // その他のエラーは一般的なErrorとしてスロー
      throw new Error("Failed to upload document", { cause: error });
    }
  }
}
