import type { UserId } from "../../domain/user/index.js";

export type ImageStreamResult = {
  stream: ReadableStream;
  mimeType: string;
  fileName: string;
  fileSize?: number;
  lastModified?: Date;
  etag?: string;
};

/**
 * 外部ストレージPort
 */
export interface DocumentStorage {
  uploadDocument(
    tempFilePath: string,
    metadata: {
      documentId: string;
      ownerId: UserId;
      filename: string;
    },
  ): Promise<{
    filePath: string;
    uploadedAt: Date;
  }>;

  deleteDocument(filePath: string): Promise<void>;

  /**
   * 指定された画像のストリームを取得
   * @param documentId ドキュメントID
   * @param imagePath 相対画像パス (例: "subfolder/page_1.jpg")
   * @param clientETag クライアント側のETag (If-None-Matchヘッダー値)
   * @returns 画像ストリーム情報またはnull(304 Not Modified)
   */
  getImageStream(
    documentId: string,
    imagePath: string,
    clientETag?: string,
  ): Promise<ImageStreamResult | null>;
}
