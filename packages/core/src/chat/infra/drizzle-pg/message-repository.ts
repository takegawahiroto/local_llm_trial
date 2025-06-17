import { eq } from "drizzle-orm";
import type { InferSelectModel } from "drizzle-orm";

import type { TransactionAdapter, Tx } from "@core/shared";
import type { DrizzlePgTransaction } from "@core/shared/transaction/drizzle-pg";
import { UserId } from "@core/user/domain/model";
import {
  type ChatSessionId,
  ChatSessionId as ChatSessionIdFactory,
} from "../../domain/chat-session-model";
import {
  type ChatMessageId,
  ChatMessageModel,
  type MessageSender,
} from "../../domain/chat-message-model";
import type { ChatMessageRepository } from "../../domain/repository";
import { chatMessages } from "./schema";

type ChatMessageRow = InferSelectModel<typeof chatMessages>;

/**
 * Drizzle implementation of ChatMessageRepository
 */
export class DrizzleChatMessageRepository implements ChatMessageRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async save(tx: Tx, message: ChatMessageModel): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      await transaction.insert(chatMessages).values({
        id: message.id as string,
        sessionId: message.sessionId as string,
        userId: message.userId as string,
        sender: message.sender,
        content: message.content,
        createdAt: message.createdAt,
      });
    } catch (error) {
      throw new Error("Failed to save chat message", { cause: error });
    }
  }

  async findById(tx: Tx, messageId: ChatMessageId): Promise<ChatMessageModel | null> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      const result = await transaction
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.id, messageId as string))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      return this.mapRowToModel(row);
    } catch (error) {
      throw new Error("Failed to find chat message by ID", { cause: error });
    }
  }

  async findBySessionId(tx: Tx, sessionId: ChatSessionId): Promise<ChatMessageModel[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      const results = await transaction
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.sessionId, sessionId as string))
        .orderBy(chatMessages.createdAt);

      return results.map((row) => this.mapRowToModel(row));
    } catch (error) {
      throw new Error("Failed to find chat messages by session ID", { cause: error });
    }
  }

  async deleteBySessionId(tx: Tx, sessionId: ChatSessionId): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      await transaction.delete(chatMessages).where(eq(chatMessages.sessionId, sessionId as string));
    } catch (error) {
      throw new Error("Failed to delete chat messages by session ID", { cause: error });
    }
  }

  private mapRowToModel(row: ChatMessageRow): ChatMessageModel {
    try {
      return ChatMessageModel.fromObject({
        id: row.id,
        sessionId: ChatSessionIdFactory.fromString(row.sessionId),
        userId: UserId.fromString(row.userId),
        sender: row.sender as MessageSender,
        content: row.content,
        createdAt: row.createdAt,
      });
    } catch (error) {
      throw new Error("Failed to map database row to chat message model", { cause: error });
    }
  }
}
