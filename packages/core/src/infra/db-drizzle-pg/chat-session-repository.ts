import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DrizzlePgTransaction } from "@repo/shared/infra/drizzle-pg";
import type { InferSelectModel } from "drizzle-orm";
import { and, eq } from "drizzle-orm";
import {
  type ChatSessionId,
  ChatSessionModel,
  type ChatSessionRepository,
  type ChatSessionStatus,
  type ChatSessionSummary,
} from "../../domain/chat/index.js";
import { DocumentId } from "../../domain/document/index.js";
import { UserId } from "../../domain/user/index.js";
import { chatSessions } from "./schemas.js";

type ChatSessionRow = InferSelectModel<typeof chatSessions>;

/**
 * Drizzle implementation of ChatSessionRepository
 */
export class DrizzleChatSessionRepository implements ChatSessionRepository {
  constructor(private readonly transactionAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async save(tx: Tx, session: ChatSessionModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      await transaction
        .insert(chatSessions)
        .values({
          id: session.id as string,
          userId: session.userId as string,
          documentId: session.documentId as string,
          deleted: session.deleted,
          status: session.status,
          lastStatusUpdated: session.lastStatusUpdated,
          lastUpdatedAt: session.lastUpdatedAt,
          createdAt: session.createdAt,
        })
        .onConflictDoUpdate({
          target: chatSessions.id,
          set: {
            deleted: session.deleted,
            status: session.status,
            lastStatusUpdated: session.lastStatusUpdated,
            lastUpdatedAt: session.lastUpdatedAt,
          },
        });
    } catch (error) {
      throw new Error("Failed to save chat session", { cause: error });
    }
  }

  async findById(tx: Tx, sessionId: ChatSessionId): Promise<ChatSessionModel | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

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
    tx: Tx,
    userId: UserId,
    documentId: DocumentId,
  ): Promise<ChatSessionModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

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

  async findSummariesByUserId(tx: Tx, userId?: UserId): Promise<ChatSessionSummary[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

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

  async delete(tx: Tx, sessionId: ChatSessionId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);
      await transaction.delete(chatSessions).where(eq(chatSessions.id, sessionId as string));
    } catch (error) {
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }

  async updateStatus(tx: Tx, sessionId: ChatSessionId, status: ChatSessionStatus): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);
      const now = new Date();
      await transaction
        .update(chatSessions)
        .set({
          status,
          lastStatusUpdated: now,
          lastUpdatedAt: now,
        })
        .where(eq(chatSessions.id, sessionId as string));
    } catch (error) {
      throw new Error("Failed to update chat session status", { cause: error });
    }
  }

  private mapRowToModel(row: ChatSessionRow): ChatSessionModel {
    try {
      return ChatSessionModel.fromObject({
        id: row.id,
        userId: UserId.fromString(row.userId),
        documentId: DocumentId.fromString(row.documentId),
        deleted: row.deleted,
        status: row.status as ChatSessionStatus,
        lastStatusUpdated: row.lastStatusUpdated,
        lastUpdatedAt: row.lastUpdatedAt,
        createdAt: row.createdAt,
      });
    } catch (error) {
      throw new Error("Failed to map database row to chat session model", { cause: error });
    }
  }
}
