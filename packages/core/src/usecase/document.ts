import { createLogger, type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
import {
  DocumentAccessDeniedError,
  type DocumentAnalysisResult,
  DocumentId,
  DocumentModel,
  DocumentNotFoundError,
  type DocumentRepository,
} from "../domain/document/index.js";
import { UserId } from "../domain/user/index.js";
import type {
  DocumentAnalysisQueue,
  DocumentMetadataExtractor,
  DocumentStorage,
  ImageStreamResult,
} from "./ports/index.js";

const logger = createLogger("DocumentUseCase");

/**
 * ドキュメント詳細情報（DTO）
 */
export type DocumentDetail = Omit<DocumentModel, never>;

/**
 * ドキュメント取得用入力データのzodスキーマ
 */
export const GetDocumentByIdInputSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  requestUserId: z.string().min(1, "Request user ID is required"),
});

/**
 * ドキュメント取得用入力データ
 */
export type GetDocumentByIdInput = z.infer<typeof GetDocumentByIdInputSchema>;
/**
 * ドキュメント取得
 */
export const getDocumentById = async ({
  input,
  transactionManager,
  documentRepository,
}: {
  input: GetDocumentByIdInput;
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
}): Promise<DocumentDetail | null> => {
  try {
    const validatedInput = GetDocumentByIdInputSchema.parse(input);
    const doc = await transactionManager.executeInTx(async (tx) => {
      return documentRepository.findById(tx, DocumentId.fromString(validatedInput.documentId));
    });
    if (!doc) {
      return null;
    }

    // 所有者権限チェック
    if (doc.ownerId !== validatedInput.requestUserId) {
      throw new DocumentAccessDeniedError(
        `Access denied for document: ${validatedInput.documentId}`,
      );
    }

    return doc;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get document", { cause: error });
  }
};

/**
 * ドキュメント一覧取得用入力データのzodスキーマ
 */
export const ListDocumentsByOwnerInputSchema = z.object({
  ownerId: z.string().min(1, "Owner ID is required"),
});

/**
 * ドキュメント一覧取得用入力データ
 */
export type ListDocumentsByOwnerInput = z.infer<typeof ListDocumentsByOwnerInputSchema>;

/**
 * ドキュメント一覧取得
 */
export const listDocumentsByOwner = async ({
  input,
  transactionManager,
  documentRepository,
}: {
  input: ListDocumentsByOwnerInput;
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
}): Promise<DocumentDetail[]> => {
  try {
    const validatedInput = ListDocumentsByOwnerInputSchema.parse(input);
    const documents = await transactionManager.executeInTx(async (tx) => {
      return documentRepository.findByOwnerId(tx, UserId.fromString(validatedInput.ownerId));
    });
    return documents;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to list documents by owner", { cause: error });
  }
};

/**
 * ドキュメント削除用入力データのzodスキーマ
 */
export const DeleteDocumentByIdInputSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  requestUserId: z.string().min(1, "Request user ID is required"),
});

/**
 * ドキュメント削除用入力データ
 */
export type DeleteDocumentByIdInput = z.infer<typeof DeleteDocumentByIdInputSchema>;

/**
 * ドキュメント削除
 */
export const deleteDocumentById = async ({
  input,
  transactionManager,
  documentRepository,
}: {
  input: DeleteDocumentByIdInput;
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
}): Promise<void> => {
  try {
    const validatedInput = DeleteDocumentByIdInputSchema.parse(input);
    const existingDocument = await transactionManager.executeInTx(async (tx) => {
      return documentRepository.findById(tx, DocumentId.fromString(validatedInput.documentId));
    });
    if (!existingDocument) {
      throw new DocumentNotFoundError(`Document not found: ${validatedInput.documentId}`);
    }

    // 所有者権限チェック
    if (existingDocument.ownerId !== validatedInput.requestUserId) {
      throw new DocumentAccessDeniedError(
        `Access denied for document: ${validatedInput.documentId}`,
      );
    }

    await transactionManager.executeInTx(async (tx) => {
      await documentRepository.delete(tx, DocumentId.fromString(validatedInput.documentId));
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to delete document", { cause: error });
  }
};

/**
 * ドキュメント画像取得用入力データのzodスキーマ
 */
export const GetDocumentImageInputSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  imagePath: z.string().min(1, "Image path is required"),
  userId: z.string().min(1, "User ID is required"),
  clientETag: z.string().optional(),
});

/**
 * ドキュメント画像取得用入力データ
 */
export type GetDocumentImageInput = z.infer<typeof GetDocumentImageInputSchema>;

/**
 * ドキュメント画像取得
 */
export const getDocumentImage = async ({
  input,
  documentStorage,
}: {
  input: GetDocumentImageInput;
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
  documentStorage: DocumentStorage;
}): Promise<ImageStreamResult | null> => {
  try {
    const validatedInput = GetDocumentImageInputSchema.parse(input);

    //  画像は大量にアクセスが来るので都度DBにアクセスし、権限判定は行わない

    return await documentStorage.getImageStream(
      validatedInput.documentId,
      validatedInput.imagePath,
      validatedInput.clientETag,
    );
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get document image", { cause: error });
  }
};

/**
 * ドキュメント解析結果更新用入力データのzodスキーマ
 */
export const UpdateAnalysisResultInputSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  result: z.union([
    z.object({
      status: z.literal("COMPLETED"),
      summary: z.string().min(1, "Summary is required"),
      outputJsonPath: z.string().min(1, "Output path is required"),
      imageBasePath: z.string().min(1, "Image base path is required"),
    }),
    z.object({
      status: z.literal("FAILED"),
      errorMessage: z.string(),
    }),
  ]),
});

/**
 * ドキュメント解析結果更新用入力データ
 */
export type UpdateAnalysisResultInput = z.infer<typeof UpdateAnalysisResultInputSchema>;

/**
 * ドキュメント解析結果更新
 */
export const updateAnalysisResult = async ({
  input,
  transactionManager,
  documentRepository,
}: {
  input: UpdateAnalysisResultInput;
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
}): Promise<void> => {
  try {
    const validatedInput = UpdateAnalysisResultInputSchema.parse(input);
    const existingDocument = await transactionManager.executeInTx(async (tx) => {
      return await documentRepository.findById(
        tx,
        DocumentId.fromString(validatedInput.documentId),
      );
    });
    if (!existingDocument) {
      throw new DocumentNotFoundError(`Document not found: ${validatedInput.documentId}`);
    }

    let analysisResult: DocumentAnalysisResult;

    switch (validatedInput.result.status) {
      case "COMPLETED":
        analysisResult = {
          status: "COMPLETED",
          outputJsonPath: validatedInput.result.outputJsonPath,
          summary: validatedInput.result.summary,
          imageBasePath: validatedInput.result.imageBasePath,
        };
        break;
      case "FAILED":
        analysisResult = {
          status: "FAILED",
          errorMessage: validatedInput.result.errorMessage,
        };
        break;
    }

    const updatedDocument = DocumentModel.updateAnalysisResult(existingDocument, analysisResult);
    logger.debug("Updating analysis result for document:", {
      context: {
        documentId: validatedInput.documentId,
        status: validatedInput.result.status,
      },
    });

    await transactionManager.executeInTx(async (tx) => {
      await documentRepository.save(tx, updatedDocument);
    });
  } catch (error) {
    logger.error("Failed to update analysis result", { error });
    throwIfCustomError(error);
    throw new Error("Failed to update analysis result", { cause: error });
  }
};

/**
 * ドキュメントアップロード用入力データのzodスキーマ
 */
export const UploadDocumentInputSchema = z.object({
  ownerId: z.string().min(1, "Owner ID is required"),
  title: z.string().min(1, "Title is required"),
  tempLocalFilePath: z.string().min(1, "File path is required"),
});

/**
 * ドキュメントアップロード用入力データ
 */
export type UploadDocumentInput = z.infer<typeof UploadDocumentInputSchema>;

/**
 * ドキュメントアップロード
 */
export const uploadDocument = async ({
  input,
  transactionManager,
  documentRepository,
  documentMetadataExtractor,
  documentStorage,
  documentAnalysisQueue,
}: {
  input: UploadDocumentInput;
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
  documentMetadataExtractor: DocumentMetadataExtractor;
  documentStorage: DocumentStorage;
  documentAnalysisQueue: DocumentAnalysisQueue;
}): Promise<DocumentId> => {
  try {
    const validatedInput = UploadDocumentInputSchema.parse(input);

    // 1. ファイル情報抽出
    const fileInfo = await documentMetadataExtractor.extractFileInfo(
      validatedInput.tempLocalFilePath,
    );

    // 2. 外部ストレージに保存
    const documentId = DocumentId.create();
    const { filePath } = await documentStorage.uploadDocument(validatedInput.tempLocalFilePath, {
      ownerId: UserId.fromString(validatedInput.ownerId),
      documentId,
      filename: fileInfo.filename,
    });

    // 3. ドメインモデル作成（検証含む）
    const document = DocumentModel.fromObject({
      id: documentId,
      ownerId: validatedInput.ownerId as string,
      title: validatedInput.title,
      filename: fileInfo.filename,
      filePath: filePath,
      fileSize: fileInfo.fileSize,
      mimeType: fileInfo.mimeType as "application/pdf",
      analysisResult: { status: "PENDING" },
    });

    // 4. 解析キュー投入
    await documentAnalysisQueue.enqueue(document.id, document.filePath);

    // 5. DB保存
    await transactionManager.executeInTx(async (tx) => {
      await documentRepository.save(tx, document);
    });

    return document.id;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to upload document", { cause: error });
  }
};
