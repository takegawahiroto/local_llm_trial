import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import {
  ChatMessageModel,
  type ChatMessageRepository,
  ChatSessionId,
  type MessageSender,
} from "../../domain/chat/index.js";
import { UserId } from "../../domain/user/index.js";

/**
 * DynamoDBを使用したChatMessageRepositoryの実装
 */
export class DynamoDBChatMessageRepository implements ChatMessageRepository {
  private readonly transactionAdapter: TransactionAdapter<DynamoDBTransaction>;
  private readonly tableName: string;

  constructor(
    transactionAdapter: TransactionAdapter<DynamoDBTransaction>,
    tableName: string = "chat-messages",
  ) {
    this.transactionAdapter = transactionAdapter;
    this.tableName = tableName;
  }

  async save(tx: Tx, message: ChatMessageModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const createdAt = message.createdAt.toISOString();
      const item = {
        sessionId: message.sessionId as string,
        SK: `${createdAt}#${message.id}`,
        id: message.id as string,
        userId: message.userId as string,
        sender: message.sender,
        content: message.content,
        createdAt,
      };

      transaction.addItem({
        Put: {
          TableName: this.tableName,
          Item: item,
        },
      });
    } catch (error) {
      throw new Error("Failed to save chat message", { cause: error });
    }
  }

  async findBySessionId(tx: Tx, sessionId: ChatSessionId): Promise<ChatMessageModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // Composite Keyで直接クエリ（GSI不要）
      const command = new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "sessionId = :sessionId",
        ExpressionAttributeValues: {
          ":sessionId": sessionId as string,
        },
        ScanIndexForward: true, // createdAtの昇順
      });

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      return result.Items.map((item) => this.mapItemToModel(item));
    } catch (error) {
      throw new Error("Failed to find chat messages by session ID", { cause: error });
    }
  }

  async deleteBySessionId(tx: Tx, sessionId: ChatSessionId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // まずセッションIDに紐づくメッセージを全て取得
      const messages = await this.findBySessionId(tx, sessionId);

      // 各メッセージを削除トランザクションに追加（Composite Key使用）
      for (const message of messages) {
        const createdAt = message.createdAt.toISOString();
        const sk = `${createdAt}#${message.id}`;

        transaction.addItem({
          Delete: {
            TableName: this.tableName,
            Key: {
              sessionId: sessionId as string,
              SK: sk,
            },
          },
        });
      }
    } catch (error) {
      throw new Error("Failed to delete chat messages by session ID", { cause: error });
    }
  }

  private mapItemToModel(item: Record<string, unknown>): ChatMessageModel {
    try {
      return ChatMessageModel.fromObject({
        id: item.id as string,
        sessionId: ChatSessionId.fromString(item.sessionId as string),
        userId: UserId.fromString(item.userId as string),
        sender: item.sender as MessageSender,
        content: item.content as string,
        createdAt: new Date(item.createdAt as string),
      });
    } catch (error) {
      throw new Error("Failed to map DynamoDB item to chat message model", { cause: error });
    }
  }
}
