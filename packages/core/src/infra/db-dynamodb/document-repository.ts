import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import {
  type DocumentAnalysisResult,
  type DocumentId,
  DocumentModel,
  type DocumentRepository,
} from "../../domain/document/index.js";
import { UserId } from "../../domain/user/index.js";

/**
 * DynamoDBを使用したDocumentRepositoryの実装
 */
export class DynamoDBDocumentRepository implements DocumentRepository {
  private readonly transactionAdapter: TransactionAdapter<DynamoDBTransaction>;
  private readonly tableName: string;

  constructor(
    transactionAdapter: TransactionAdapter<DynamoDBTransaction>,
    tableName: string = "documents",
  ) {
    this.transactionAdapter = transactionAdapter;
    this.tableName = tableName;
  }

  async save(tx: Tx, document: DocumentModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // 既存ドキュメントかどうかを確認（idがあるかで判断）
      let uploadedAt: string;
      let analyzedAt: string | null = null;

      // 既存ドキュメントの場合、元のuploadedAtを取得
      const existingDocument = await this.findById(tx, document.id);
      if (existingDocument) {
        // 既存ドキュメントの場合、元のuploadedAtを維持
        const existingItem = await this._getExistingItem(tx, document.id);
        uploadedAt = (existingItem?.uploadedAt as string) || new Date().toISOString();
        analyzedAt = document.analysisResult ? new Date().toISOString() : null;
      } else {
        // 新規ドキュメントの場合
        uploadedAt = new Date().toISOString();
        analyzedAt = document.analysisResult ? uploadedAt : null;
      }

      const item = {
        ownerId: document.ownerId as string,
        SK: `${uploadedAt}#${document.id}`,
        id: document.id as string,
        filename: document.filename,
        filePath: document.filePath,
        fileSize: document.fileSize,
        mimeType: document.mimeType,
        analysisResult: document.analysisResult || null,
        uploadedAt,
        analyzedAt,
      };

      transaction.addItem({
        Put: {
          TableName: this.tableName,
          Item: item,
        },
      });
    } catch (error) {
      throw new Error("Failed to save document", { cause: error });
    }
  }

  private async _getExistingItem(
    tx: Tx,
    documentId: DocumentId,
  ): Promise<Record<string, unknown> | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "DocumentIdIndex",
        KeyConditionExpression: "id = :documentId",
        ExpressionAttributeValues: {
          ":documentId": documentId as string,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        return null;
      }

      return result.Items[0];
    } catch (error) {
      return null;
    }
  }

  async findById(tx: Tx, documentId: DocumentId): Promise<DocumentModel | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // DocumentIdIndex GSIを使用してScanを回避
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "DocumentIdIndex",
        KeyConditionExpression: "id = :documentId",
        ExpressionAttributeValues: {
          ":documentId": documentId as string,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        return null;
      }

      return this.mapItemToModel(result.Items[0]);
    } catch (error) {
      throw new Error("Failed to find document by ID", { cause: error });
    }
  }

  async findByOwnerId(tx: Tx, ownerId: UserId): Promise<DocumentModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // Composite Keyで直接クエリ（GSI不要）
      const command = new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "ownerId = :ownerId",
        ExpressionAttributeValues: {
          ":ownerId": ownerId as string,
        },
        ScanIndexForward: true, // uploadedAtの昇順
      });

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      return result.Items.map((item) => this.mapItemToModel(item));
    } catch (error) {
      throw new Error("Failed to find documents by owner ID", { cause: error });
    }
  }

  async delete(tx: Tx, documentId: DocumentId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // DocumentIdIndex GSIを使用してドキュメントを取得
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "DocumentIdIndex",
        KeyConditionExpression: "id = :documentId",
        ExpressionAttributeValues: {
          ":documentId": documentId as string,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        return; // ドキュメントが存在しない場合は何もしない
      }

      const item = result.Items[0];

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            ownerId: item.ownerId as string,
            SK: item.SK as string,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to delete document", { cause: error });
    }
  }

  async deleteByOwnerIdAndDocumentId(
    tx: Tx,
    ownerId: UserId,
    documentId: DocumentId,
  ): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // DocumentIdIndex GSIを使用してドキュメントを取得
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "DocumentIdIndex",
        KeyConditionExpression: "id = :documentId",
        FilterExpression: "ownerId = :ownerId",
        ExpressionAttributeValues: {
          ":documentId": documentId as string,
          ":ownerId": ownerId as string,
        },
      });

      const result = await transaction.client.send(command);
      if (!result.Items || result.Items.length === 0) {
        return;
      }

      const item = result.Items[0];
      const sk = item.SK as string;

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            ownerId: ownerId as string,
            SK: sk,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to delete document", { cause: error });
    }
  }

  private mapItemToModel(item: Record<string, unknown>): DocumentModel {
    try {
      const analysisResult =
        item.analysisResult && item.analysisResult !== null
          ? (item.analysisResult as DocumentAnalysisResult)
          : undefined;

      return DocumentModel.fromObject({
        id: item.id as string,
        ownerId: UserId.fromString(item.ownerId as string),
        filename: item.filename as string,
        filePath: item.filePath as string,
        fileSize: item.fileSize as number,
        mimeType: item.mimeType as "application/pdf",
        analysisResult,
      });
    } catch (error) {
      throw new Error("Failed to map DynamoDB item to document model", { cause: error });
    }
  }
}
