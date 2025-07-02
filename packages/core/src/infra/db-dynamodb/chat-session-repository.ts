import { GetCommand, QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/infra/dynamodb";
import {
  type ChatSessionId,
  ChatSessionModel,
  type ChatSessionRepository,
  type ChatSessionStatus,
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
        id: session.id as string,
        SK: session.id as string, // 将来拡張用に同じ値を設定
        userId: session.userId as string,
        documentId: session.documentId as string,
        "userId#documentId": `${session.userId}#${session.documentId}`, // GSI用複合キー
        deleted: session.deleted,
        status: session.status,
        lastStatusUpdated: session.lastStatusUpdated.toISOString(),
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

      // GetItemに変更（最高速）
      const command = new GetCommand({
        TableName: this.tableName,
        Key: {
          id: sessionId as string,
          SK: sessionId as string,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Item || result.Item.deleted === true) {
        return null;
      }

      return this.mapItemToModel(result.Item);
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

      // UserDocumentSessionsIndex GSIを使用
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "UserDocumentSessionsIndex",
        KeyConditionExpression: "#userDocKey = :userDocumentId",
        FilterExpression: "deleted = :deleted",
        ExpressionAttributeNames: {
          "#userDocKey": "userId#documentId",
        },
        ExpressionAttributeValues: {
          ":userDocumentId": `${userId}#${documentId}`,
          ":deleted": false,
        },
        ScanIndexForward: false, // lastUpdatedAtの降順（最新が上）
      });

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      return result.Items.map((item) => this.mapItemToModel(item));
    } catch (error) {
      throw new Error("Failed to find chat sessions by user ID and document ID", { cause: error });
    }
  }

  async findSummariesByUserId(tx: Tx, userId?: UserId): Promise<ChatSessionSummary[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      if (userId) {
        // UserSessionsIndex GSIを使用
        const command = new QueryCommand({
          TableName: this.tableName,
          IndexName: "UserSessionsIndex",
          KeyConditionExpression: "userId = :userId",
          FilterExpression: "deleted = :deleted",
          ExpressionAttributeValues: {
            ":userId": userId as string,
            ":deleted": false,
          },
          ProjectionExpression: "id, userId, documentId",
          ScanIndexForward: false, // lastUpdatedAtの降順
        });

        const result = await transaction.client.send(command);

        if (!result.Items) {
          return [];
        }

        return result.Items.map((item) => ({
          id: item.id as string,
          userId: item.userId as string,
          documentId: item.documentId as string,
        }));
      } else {
        // 全ユーザーのセッションをScan（管理用途のみ）
        const command = new ScanCommand({
          TableName: this.tableName,
          FilterExpression: "deleted = :deleted",
          ExpressionAttributeValues: {
            ":deleted": false,
          },
          ProjectionExpression: "id, userId, documentId",
        });

        const result = await transaction.client.send(command);

        if (!result.Items) {
          return [];
        }

        return result.Items.map((item) => ({
          id: item.id as string,
          userId: item.userId as string,
          documentId: item.documentId as string,
        }));
      }
    } catch (error) {
      throw new Error("Failed to find chat session summaries", { cause: error });
    }
  }

  async delete(tx: Tx, sessionId: ChatSessionId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // PKとSKで直接削除（GSI検索不要）
      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            id: sessionId as string,
            SK: sessionId as string,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }

  async updateStatus(tx: Tx, sessionId: ChatSessionId, status: ChatSessionStatus): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);
      const now = new Date().toISOString();

      transaction.addItem({
        Update: {
          TableName: this.tableName,
          Key: {
            id: sessionId as string,
            SK: sessionId as string,
          },
          UpdateExpression:
            "SET #status = :status, lastStatusUpdated = :lastStatusUpdated, lastUpdatedAt = :lastUpdatedAt",
          ExpressionAttributeNames: {
            "#status": "status",
          },
          ExpressionAttributeValues: {
            ":status": status,
            ":lastStatusUpdated": now,
            ":lastUpdatedAt": now,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to update chat session status", { cause: error });
    }
  }

  async deleteByUserIdAndSessionId(
    tx: Tx,
    userId: UserId,
    sessionId: ChatSessionId,
  ): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // GetItemでユーザー確認後、直接削除
      const getCommand = new GetCommand({
        TableName: this.tableName,
        Key: {
          id: sessionId as string,
          SK: sessionId as string,
        },
      });

      const result = await transaction.client.send(getCommand);
      if (!result.Item || result.Item.userId !== (userId as string)) {
        return; // セッションが存在しないかユーザーが異なる場合
      }

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            id: sessionId as string,
            SK: sessionId as string,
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

      // UserSessionsIndex GSIを使用
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: "UserSessionsIndex",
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
        status: (item.status as ChatSessionStatus) || "READY",
        lastStatusUpdated: new Date(
          (item.lastStatusUpdated as string) || (item.createdAt as string),
        ),
        lastUpdatedAt: new Date(item.lastUpdatedAt as string),
        createdAt: new Date(item.createdAt as string),
      });
    } catch (error) {
      throw new Error("Failed to map DynamoDB item to chat session model", { cause: error });
    }
  }
}
