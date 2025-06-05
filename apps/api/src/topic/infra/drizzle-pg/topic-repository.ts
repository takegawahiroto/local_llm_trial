import { and, eq, like } from "drizzle-orm";

import type { DrizzlePgTransaction, TransactionAdapter, Tx } from "../../../shared";
import { TopicDomainError } from "../../domain/error";
import type { TopicListFilter, TopicRepository } from "../../domain/repository";
import { type TopicId, TopicModel } from "../../domain/topic-model";
import { topics } from "./schema";

const ErrCodes = TopicDomainError.codes;

/**
 * Drizzle implementation of TopicRepository
 */
export class DrizzleTopicRepository implements TopicRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async save(tx: Tx, topic: TopicModel): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      await transaction
        .insert(topics)
        .values({
          id: topic.id as string,
          title: topic.title,
          description: topic.description || null,
          creatorId: topic.creatorId,
          createdAt: topic.createdAt,
          updatedAt: topic.updatedAt,
        })
        .onConflictDoUpdate({
          target: topics.id,
          set: {
            title: topic.title,
            description: topic.description || null,
            updatedAt: topic.updatedAt,
          },
        });
    } catch (error) {
      throw new TopicDomainError("Failed to save topic", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async findById(tx: Tx, topicId: TopicId): Promise<TopicModel | null> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      const result = await transaction
        .select()
        .from(topics)
        .where(eq(topics.id, topicId as string))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      return TopicModel.fromObject({
        id: row.id,
        title: row.title,
        description: row.description || undefined,
        creatorId: row.creatorId,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      });
    } catch (error) {
      throw new TopicDomainError("Failed to find topic by ID", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async findByFilter(tx: Tx, filter?: TopicListFilter): Promise<TopicModel[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      let query = transaction.select().from(topics);

      // フィルター適用
      if (filter?.creatorId) {
        query = query.where(eq(topics.creatorId, filter.creatorId as string));
      }

      // 作成日時降順でソート
      query = query.orderBy(topics.createdAt);

      const results = await query;

      return results.map((row) =>
        TopicModel.fromObject({
          id: row.id,
          title: row.title,
          description: row.description || undefined,
          creatorId: row.creatorId,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        }),
      );
    } catch (error) {
      throw new TopicDomainError("Failed to find topics by filter", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async delete(tx: Tx, topicId: TopicId): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      await transaction.delete(topics).where(eq(topics.id, topicId as string));
    } catch (error) {
      throw new TopicDomainError("Failed to delete topic", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }
}
