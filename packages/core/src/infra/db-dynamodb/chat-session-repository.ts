import { QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import {
  type ChatSessionId,
  ChatSessionModel,
  type ChatSessionRepository,
  type ChatSessionSummary,
} from "../../domain/chat/index.js";
import { DocumentId } from "../../domain/document/index.js";
import { UserId } from "../../domain/user/index.js";

/**
 * DynamoDBを使用したChatSessionRepositoryの実装
 */
export class DynamoDBChatSessionRepository implements ChatSessionRepository {
  private readonly transactionAdapter: TransactionAdapter<DynamoDBTransaction>;
  private readonly tableName: string;

  constructor(
    transactionAdapter: TransactionAdapter<DynamoDBTransaction>,
    tableName: string = "chat-sessions",
  ) {
    this.transactionAdapter = transactionAdapter;
    this.tableName = tableName;
  }

  async save(tx: Tx, session: ChatSessionModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const lastUpdatedAt = session.lastUpdatedAt.toISOString();
      const item = {
        userId: session.userId as string,
        SK: `${lastUpdatedAt}#${session.documentId}#${session.id}`,
        id: session.id as string,
        documentId: session.documentId as string,
        deleted: session.deleted,
        lastUpdatedAt,
        createdAt: session.createdAt.toISOString(),
      };

      transaction.addItem({
        Put: {
          TableName: this.tableName,
          Item: item,
        },
      });
    } catch (error) {
      throw new Error("Failed to save chat session", { cause: error });
    }
  }

  async findById(tx: Tx, sessionId: ChatSessionId): Promise<ChatSessionModel | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // SessionIdIndex GSIを使用してScanを回避
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "SessionIdIndex",
        KeyConditionExpression: "id = :sessionId",
        FilterExpression: "deleted = :deleted",
        ExpressionAttributeValues: {
          ":sessionId": sessionId as string,
          ":deleted": false,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        return null;
      }

      return this.mapItemToModel(result.Items[0]);
    } catch (error) {
      throw new Error("Failed to find chat session by ID", { cause: error });
    }
  }

  async findByUserIdAndDocumentId(
    tx: Tx,
    userId: UserId,
    documentId: DocumentId,
  ): Promise<ChatSessionModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // ユーザーIDでクエリしてアプリケーション層でドキュメントIDフィルタリング
      const command = new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "userId = :userId",
        FilterExpression: "deleted = :deleted",
        ExpressionAttributeValues: {
          ":userId": userId as string,
          ":deleted": false,
        },
        ScanIndexForward: false, // lastUpdatedAtの降順（最新が上）
      });

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      // SKのフォーマット: lastUpdatedAt#documentId#sessionId
      // アプリケーション層でドキュメントIDフィルタリング
      const filteredItems = result.Items.filter((item) => {
        const sk = item.SK as string;
        const parts = sk.split("#");
        return parts.length >= 3 && parts[1] === (documentId as string);
      });

      return filteredItems.map((item) => this.mapItemToModel(item));
    } catch (error) {
      throw new Error("Failed to find chat sessions by user ID and document ID", { cause: error });
    }
  }

  async findSummariesByUserId(tx: Tx, userId?: UserId): Promise<ChatSessionSummary[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      let command: QueryCommand | ScanCommand;
      if (userId) {
        // Composite Keyで直接クエリ（GSI不要）
        command = new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "userId = :userId",
          FilterExpression: "deleted = :deleted",
          ExpressionAttributeValues: {
            ":userId": userId as string,
            ":deleted": false,
          },
          ProjectionExpression: "id, userId, documentId",
          ScanIndexForward: true,
        });
      } else {
        // 全体をスキャンして削除されていないセッションを取得
        command = new ScanCommand({
          TableName: this.tableName,
          FilterExpression: "deleted = :deleted",
          ExpressionAttributeValues: {
            ":deleted": false,
          },
          ProjectionExpression: "id, userId, documentId",
        });
      }

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      return result.Items.map((item) => ({
        id: item.id as string,
        userId: item.userId as string,
        documentId: item.documentId as string,
      }));
    } catch (error) {
      throw new Error("Failed to find chat session summaries", { cause: error });
    }
  }

  async delete(tx: Tx, sessionId: ChatSessionId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // まずセッションを取得してPKとSKを特定
      const session = await this.findById(tx, sessionId);
      if (!session) {
        return; // セッションが存在しない場合は何もしない
      }

      // SKを再構成
      const lastUpdatedAt = session.lastUpdatedAt.toISOString();
      const sk = `${lastUpdatedAt}#${session.documentId}#${sessionId}`;

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            userId: session.userId as string,
            SK: sk,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }

  async deleteByUserIdAndSessionId(
    tx: Tx,
    userId: UserId,
    sessionId: ChatSessionId,
  ): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // まずセッションを取得してSKを特定
      const session = await this.findById(tx, sessionId);
      if (!session) {
        return; // セッションが存在しない場合は何もしない
      }

      // SKを再構成
      const lastUpdatedAt = session.lastUpdatedAt.toISOString();
      const sk = `${lastUpdatedAt}#${session.documentId}#${sessionId}`;

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            userId: userId as string,
            SK: sk,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }

  async findByUserId(tx: Tx, userId: UserId): Promise<ChatSessionModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const command = new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "userId = :userId",
        FilterExpression: "deleted = :deleted",
        ExpressionAttributeValues: {
          ":userId": userId as string,
          ":deleted": false,
        },
        ScanIndexForward: true,
      });

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      return result.Items.map((item) => this.mapItemToModel(item));
    } catch (error) {
      throw new Error("Failed to find chat sessions by user ID", { cause: error });
    }
  }

  private mapItemToModel(item: Record<string, unknown>): ChatSessionModel {
    try {
      return ChatSessionModel.fromObject({
        id: item.id as string,
        userId: UserId.fromString(item.userId as string),
        documentId: DocumentId.fromString(item.documentId as string),
        deleted: item.deleted as boolean,
        lastUpdatedAt: new Date(item.lastUpdatedAt as string),
        createdAt: new Date(item.createdAt as string),
      });
    } catch (error) {
      throw new Error("Failed to map DynamoDB item to chat session model", { cause: error });
    }
  }
}
