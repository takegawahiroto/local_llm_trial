import * as fs from "node:fs/promises";
import * as path from "node:path";

import type { UserId } from "../../../domain/user/index.js";
import type { DocumentStorage, ImageStreamResult } from "../../../usecase/ports/index.js";

export class LocalDocumentStorage implements DocumentStorage {
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  async uploadDocument(
    tempFilePath: string,
    metadata: {
      ownerId: UserId;
      documentId: string;
      filename: string;
    },
  ): Promise<{
    filePath: string;
    uploadedAt: Date;
  }> {
    // ファイルの存在確認
    const stats = await fs.stat(tempFilePath);
    if (!stats.isFile()) {
      throw new Error(`File not found: ${tempFilePath}`);
    }

    // 保存先ディレクトリ作成（階層構造）
    const userDir = path.join(this.baseDir, "users", metadata.ownerId.toString());
    await fs.mkdir(userDir, { recursive: true });

    // ファイル名の重複回避
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileExtension = path.extname(metadata.filename);
    const baseName = path.basename(metadata.filename, fileExtension);
    const uniqueFilename = `${baseName}_${timestamp}${fileExtension}`;

    const destinationPath = path.join(userDir, uniqueFilename);

    // ファイルコピー
    await fs.copyFile(tempFilePath, destinationPath);

    // メタデータファイル作成（テスト用の情報保存）
    const uploadedAt = new Date();
    const metadataPath = path.join(userDir, `${uniqueFilename}.meta.json`);
    const metadataContent = {
      ownerId: metadata.ownerId.toString(),
      originalFilename: metadata.filename,
      uploadedAt: uploadedAt.toISOString(),
      fileSize: stats.size,
    };
    await fs.writeFile(metadataPath, JSON.stringify(metadataContent, null, 2));

    // 相対パス返却（baseDir からの相対パス）
    const relativePath = path.relative(this.baseDir, destinationPath);

    return {
      filePath: relativePath,
      uploadedAt,
    };
  }

  async deleteDocument(filePath: string): Promise<void> {
    const fullPath = path.join(this.baseDir, filePath);
    const metadataPath = `${fullPath}.meta.json`;

    try {
      // ファイル削除
      await fs.unlink(fullPath);
    } catch (error) {
      // ファイルが存在しない場合は無視
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    try {
      // メタデータファイル削除
      await fs.unlink(metadataPath);
    } catch (error) {
      // メタデータファイルが存在しない場合は無視
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn(`Failed to delete metadata file: ${metadataPath}`, error);
      }
    }
  }

  async getImageStream(
    documentId: string,
    imagePath: string,
    clientETag?: string,
  ): Promise<ImageStreamResult | null> {
    const fullImagePath = path.join(this.baseDir, "documents", documentId, "images", imagePath);

    try {
      const stats = await fs.stat(fullImagePath);
      const etag = `${stats.mtime.getTime()}-${stats.size}`;

      if (clientETag && clientETag === etag) {
        return null;
      }

      const fileBuffer = await fs.readFile(fullImagePath);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(fileBuffer));
          controller.close();
        },
      });

      return {
        stream,
        mimeType: this.getMimeTypeFromPath(imagePath),
        fileName: path.basename(imagePath),
        fileSize: stats.size,
        lastModified: stats.mtime,
        etag,
      };
    } catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        throw new Error(`Image not found: ${documentId}/${imagePath}`);
      }
      throw error;
    }
  }

  private getMimeTypeFromPath(filePath: string): string {
    const extension = path.extname(filePath).toLowerCase();
    const imageTypes: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".gif": "image/gif",
      ".webp": "image/webp",
    };
    return imageTypes[extension] || "application/octet-stream";
  }

  // テスト用ヘルパーメソッド
  async getStoredFileInfo(filePath: string): Promise<{
    exists: boolean;
    metadata?: unknown;
  }> {
    const fullPath = path.join(this.baseDir, filePath);
    const metadataPath = `${fullPath}.meta.json`;

    try {
      await fs.access(fullPath);
      const metadataContent = await fs.readFile(metadataPath, "utf8");
      return {
        exists: true,
        metadata: JSON.parse(metadataContent),
      };
    } catch {
      return { exists: false };
    }
  }

  // テスト用クリーンアップメソッド
  async cleanup(): Promise<void> {
    try {
      await fs.rm(this.baseDir, { recursive: true, force: true });
    } catch (error) {
      console.warn(`Failed to cleanup local storage: ${this.baseDir}`, error);
    }
  }
}
