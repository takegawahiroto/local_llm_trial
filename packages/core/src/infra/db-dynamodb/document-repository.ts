import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { createLogger, type TransactionAdapter, type Tx } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/infra/dynamodb";
import {
  type DocumentAnalysisResult,
  type DocumentId,
  DocumentModel,
  type DocumentModelInput,
  type DocumentRepository,
} from "../../domain/document/index.js";
import { UserId } from "../../domain/user/index.js";

const logger = createLogger("DynamoDBDocumentRepository");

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
        id: document.id as string,
        SK: document.id as string, // 将来拡張用に同じ値を設定
        title: document.title,
        ownerId: document.ownerId as string,
        filename: document.filename,
        filePath: document.filePath,
        fileSize: document.fileSize,
        mimeType: document.mimeType,
        analysisResult: document.analysisResult || null,
        uploadedAt,
        analyzedAt,
      } as DocumentModelInput;

      logger.debug("Saving document item to DynamoDB", { context: { item } });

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

      // GetItemに変更（最高速）
      const command = new GetCommand({
        TableName: this.tableName,
        Key: {
          id: documentId as string,
          SK: documentId as string,
        },
      });

      const result = await transaction.client.send(command);

      return result.Item || null;
    } catch (_error) {
      return null;
    }
  }

  async findById(tx: Tx, documentId: DocumentId): Promise<DocumentModel | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // GetItemに変更（最高速）
      const command = new GetCommand({
        TableName: this.tableName,
        Key: {
          id: documentId as string,
          SK: documentId as string,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Item) {
        return null;
      }

      return this.mapItemToModel(result.Item);
    } catch (error) {
      throw new Error("Failed to find document by ID", { cause: error });
    }
  }

  async findByOwnerId(tx: Tx, ownerId: UserId): Promise<DocumentModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // OwnerDocumentsIndex GSIを使用
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "OwnerDocumentsIndex",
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

      // PKとSKで直接削除（GSI検索不要）
      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            id: documentId as string,
            SK: documentId as string,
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

      // GetItemで所有者確認後、直接削除
      const getCommand = new GetCommand({
        TableName: this.tableName,
        Key: {
          id: documentId as string,
          SK: documentId as string,
        },
      });

      const result = await transaction.client.send(getCommand);
      if (!result.Item || result.Item.ownerId !== (ownerId as string)) {
        return; // ドキュメントが存在しないか所有者が異なる場合
      }

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            id: documentId as string,
            SK: documentId as string,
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
        title: item.title as string,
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
