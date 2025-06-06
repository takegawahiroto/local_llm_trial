import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { TopicId } from "@api/topic/domain/topic-model";
import type { UserId } from "@api/user/domain/model";
import type { DocumentStorage } from "../../usecase/document-usecase";

export class S3DocumentStorage implements DocumentStorage {
  private s3Client: S3Client;
  private bucketName: string;

  constructor(config: {
    region: string;
    bucketName: string;
    accessKeyId?: string;
    secretAccessKey?: string;
  }) {
    this.s3Client = new S3Client({
      region: config.region,
      credentials:
        config.accessKeyId && config.secretAccessKey
          ? {
              accessKeyId: config.accessKeyId,
              secretAccessKey: config.secretAccessKey,
            }
          : undefined,
    });
    this.bucketName = config.bucketName;
  }

  async uploadDocument(
    tempFilePath: string,
    metadata: {
      topicId: TopicId;
      ownerId: UserId;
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

    const s3Key = `topics/${metadata.topicId}/users/${metadata.ownerId}/${uniqueFilename}`;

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
        topicId: metadata.topicId.toString(),
        ownerId: metadata.ownerId.toString(),
        originalFilename: metadata.filename,
        uploadedAt: uploadedAt.toISOString(),
      },
      // オブジェクトタグ設定
      Tagging: `topicId=${metadata.topicId}&ownerId=${metadata.ownerId}`,
    });

    await this.s3Client.send(putCommand);

    return {
      filePath: s3Key,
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

  private getMimeTypeFromExtension(extension: string): string {
    const mimeTypes: Record<string, string> = {
      ".pdf": "application/pdf",
      ".txt": "text/plain",
      ".doc": "application/msword",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };

    return mimeTypes[extension.toLowerCase()] || "application/octet-stream";
  }
}
