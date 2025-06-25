import type { UserId } from "../../domain/user/index.js";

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
}
