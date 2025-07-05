import * as fs from "node:fs/promises";
import * as path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { AwsSdkSigV4AuthInputConfig } from "@aws-sdk/core";
import { ImageNotFoundError } from "../../../domain/document/index.js";
import type { UserId } from "../../../domain/user/index.js";
import type { DocumentStorage, ImageStreamResult } from "../../../usecase/ports/index.js";

export class S3DocumentStorage implements DocumentStorage {
  private s3Client: S3Client;
  private bucketName: string;
  private prefix: string;

  constructor(config: {
    bucketName: string;
    prefix: string;
    region?: string;
    endpointUrl?: string;
    credentials: AwsSdkSigV4AuthInputConfig["credentials"];
  }) {
    this.s3Client = new S3Client({
      region: config.region,
      endpoint: config.endpointUrl,
      forcePathStyle: config.endpointUrl ? true : undefined,
      credentials: config.credentials,
    });
    this.bucketName = config.bucketName;
    this.prefix = config.prefix ?? "";
    if (!this.prefix.endsWith("/") && this.prefix.length > 0) {
      this.prefix += "/";
    }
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

    // S3キー生成（階層構造で整理）
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileExtension = path.extname(metadata.filename);
    const baseName = path.basename(metadata.filename, fileExtension);
    const uniqueFilename = `${baseName}_${timestamp}${fileExtension}`;

    const s3Key = `${this.prefix}${metadata.documentId}/${uniqueFilename}`;

    // ファイルデータ読み込み
    const fileBuffer = await fs.readFile(tempFilePath);

    // S3にアップロード
    const uploadedAt = new Date();
    const putCommand = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: s3Key,
      Body: fileBuffer,
      ContentType: this.getMimeTypeFromExtension(path.extname(metadata.filename)),
      Metadata: {
        ownerId: metadata.ownerId.toString(),
        originalFilename: metadata.filename,
        uploadedAt: uploadedAt.toISOString(),
      },
      // オブジェクトタグ設定
      Tagging: `ownerId=${metadata.ownerId}`,
    });

    await this.s3Client.send(putCommand);

    return {
      filePath: `s3://${this.bucketName}/${s3Key}`,
      uploadedAt,
    };
  }

  async deleteDocument(filePath: string): Promise<void> {
    const deleteCommand = new DeleteObjectCommand({
      Bucket: this.bucketName,
      Key: filePath,
    });

    await this.s3Client.send(deleteCommand);
  }

  async getImageStream(
    documentId: string,
    imagePath: string,
    clientETag?: string,
  ): Promise<ImageStreamResult | null> {
    const s3Key = `documents/${documentId}/images/${imagePath}`;

    const headCommand = new HeadObjectCommand({
      Bucket: this.bucketName,
      Key: s3Key,
    });

    try {
      const headResponse = await this.s3Client.send(headCommand);
      const serverETag = headResponse.ETag?.replace(/"/g, "");

      if (clientETag && serverETag && clientETag === serverETag) {
        return null;
      }

      const getCommand = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: s3Key,
      });

      const response = await this.s3Client.send(getCommand);

      return {
        stream: response.Body as ReadableStream,
        mimeType: response.ContentType || this.getMimeTypeFromPath(imagePath),
        fileName: path.basename(imagePath),
        fileSize: response.ContentLength,
        lastModified: response.LastModified,
        etag: serverETag,
      };
    } catch (error: unknown) {
      if (error instanceof Error && (error.name === "NoSuchKey" || error.name === "NotFound")) {
        throw new ImageNotFoundError(documentId, imagePath);
      }
      throw error;
    }
  }

  private getMimeTypeFromExtension(extension: string): string {
    const mimeTypes: Record<string, string> = {
      ".pdf": "application/pdf",
      ".txt": "text/plain",
      ".doc": "application/msword",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };

    return mimeTypes[extension.toLowerCase()] || "application/octet-stream";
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
}
