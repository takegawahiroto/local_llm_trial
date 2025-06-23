import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DrizzlePgTransaction } from "@repo/shared/transaction/drizzle-pg";
import type { InferSelectModel } from "drizzle-orm";
import { eq } from "drizzle-orm";
import {
  ChatMessageModel,
  type ChatMessageRepository,
  ChatSessionId,
  type MessageSender,
} from "../../domain/chat/index.js";
import { UserId } from "../../domain/user/index.js";
import { chatMessages } from "./schemas.js";

type ChatMessageRow = InferSelectModel<typeof chatMessages>;

/**
 * Drizzle implementation of ChatMessageRepository
 */
export class DrizzleChatMessageRepository implements ChatMessageRepository {
  private readonly transactionAdapter: TransactionAdapter<DrizzlePgTransaction>;

  constructor(transactionAdapter: TransactionAdapter<DrizzlePgTransaction>) {
    this.transactionAdapter = transactionAdapter;
  }

  async save(tx: Tx, message: ChatMessageModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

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

  async findBySessionId(tx: Tx, sessionId: ChatSessionId): Promise<ChatMessageModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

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
      const transaction = this.transactionAdapter.toNative(tx);
      await transaction.delete(chatMessages).where(eq(chatMessages.sessionId, sessionId as string));
    } catch (error) {
      throw new Error("Failed to delete chat messages by session ID", { cause: error });
    }
  }

  private mapRowToModel(row: ChatMessageRow): ChatMessageModel {
    try {
      return ChatMessageModel.fromObject({
        id: row.id,
        sessionId: ChatSessionId.fromString(row.sessionId),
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
