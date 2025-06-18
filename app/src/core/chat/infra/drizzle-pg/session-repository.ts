import { eq, and } from "drizzle-orm";
import type { InferSelectModel } from "drizzle-orm";

import type { DrizzlePgTransaction } from "@core/shared/transaction/drizzle-pg";
import type { TransactionManager } from "@core/shared";

import { UserId } from "@core/user";
import { DocumentId } from "@core/document";

import {
  type ChatSessionId,
  ChatSessionModel,
  type ChatSessionSummary,
} from "../../domain/chat-session-model";
import type { ChatSessionRepository } from "../../domain/repository";
import { chatSessions } from "./schema";

type ChatSessionRow = InferSelectModel<typeof chatSessions>;

/**
 * Drizzle implementation of ChatSessionRepository
 */
export class DrizzleChatSessionRepository implements ChatSessionRepository {
  constructor(private readonly transactionManager: TransactionManager<DrizzlePgTransaction>) {}

  async save(session: ChatSessionModel): Promise<void> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      await transaction
        .insert(chatSessions)
        .values({
          id: session.id as string,
          userId: session.userId as string,
          documentId: session.documentId as string,
          deleted: session.deleted,
          lastUpdatedAt: session.lastUpdatedAt,
          createdAt: session.createdAt,
        })
        .onConflictDoUpdate({
          target: chatSessions.id,
          set: {
            deleted: session.deleted,
            lastUpdatedAt: session.lastUpdatedAt,
          },
        });
    } catch (error) {
      throw new Error("Failed to save chat session", { cause: error });
    }
  }

  async findById(sessionId: ChatSessionId): Promise<ChatSessionModel | null> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      const result = await transaction
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.id, sessionId as string))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      return this.mapRowToModel(row);
    } catch (error) {
      throw new Error("Failed to find chat session by ID", { cause: error });
    }
  }

  async findByUserIdAndDocumentId(
    userId: UserId,
    documentId: DocumentId,
  ): Promise<ChatSessionModel[]> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      const results = await transaction
        .select()
        .from(chatSessions)
        .where(
          and(
            eq(chatSessions.userId, userId as string),
            eq(chatSessions.documentId, documentId as string),
            eq(chatSessions.deleted, false),
          ),
        )
        .orderBy(chatSessions.lastUpdatedAt);

      return results.map((row) => this.mapRowToModel(row));
    } catch (error) {
      throw new Error("Failed to find chat sessions by user ID and document ID", { cause: error });
    }
  }

  async findSummariesByUserId(userId?: UserId): Promise<ChatSessionSummary[]> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      const results = await (() => {
        if (userId) {
          return transaction
            .select({
              id: chatSessions.id,
              userId: chatSessions.userId,
              documentId: chatSessions.documentId,
            })
            .from(chatSessions)
            .where(and(eq(chatSessions.deleted, false), eq(chatSessions.userId, userId as string)))
            .orderBy(chatSessions.lastUpdatedAt);
        }
        return transaction
          .select({
            id: chatSessions.id,
            userId: chatSessions.userId,
            documentId: chatSessions.documentId,
          })
          .from(chatSessions)
          .where(eq(chatSessions.deleted, false))
          .orderBy(chatSessions.lastUpdatedAt);
      })();

      return results.map((row) => ({
        id: row.id,
        userId: row.userId,
        documentId: row.documentId,
      }));
    } catch (error) {
      throw new Error("Failed to find chat session summaries", { cause: error });
    }
  }

  async delete(sessionId: ChatSessionId): Promise<void> {
    try {
      const transaction = this.transactionManager.getCurrentTx();
      await transaction.delete(chatSessions).where(eq(chatSessions.id, sessionId as string));
    } catch (error) {
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }

  private mapRowToModel(row: ChatSessionRow): ChatSessionModel {
    try {
      return ChatSessionModel.fromObject({
        id: row.id,
        userId: UserId.fromString(row.userId),
        documentId: DocumentId.fromString(row.documentId),
        deleted: row.deleted,
        lastUpdatedAt: row.lastUpdatedAt,
        createdAt: row.createdAt,
      });
    } catch (error) {
      throw new Error("Failed to map database row to chat session model", { cause: error });
    }
  }
}
