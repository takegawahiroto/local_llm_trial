import type { TransactionManager } from "@api/shared";
import type { UserId } from "@api/user";
import type { TopicListFilter, TopicRepository } from "../domain/repository";
import { type TopicId, TopicModel } from "../domain/topic-model";
import { TopicValidationError, TopicNotFoundError, TopicPermissionDeniedError } from "../errors";

/**
 * トピック作成用入力型
 */
export type CreateTopicInput = {
  title: string;
  description?: string;
  creatorId: UserId;
};

/**
 * トピック更新用入力型
 */
export type UpdateTopicInput = {
  id: TopicId;
  title?: string;
  description?: string;
};

/**
 * トピック詳細情報（DTO）
 */
export type TopicDetail = Omit<TopicModel, "createdAt" | "updatedAt">;

/**
 * トピック一覧項目（DTO）
 */
export type TopicSummary = Omit<TopicDetail, "description">;

/**
 * トピック管理ユースケースインターフェース
 */
export interface TopicUseCase {
  /**
   * トピックを作成
   */
  createTopic: (input: CreateTopicInput) => Promise<TopicId>;

  /**
   * トピックを更新
   */
  updateTopic: (input: UpdateTopicInput, requesterId: UserId) => Promise<void>;

  /**
   * 指定されたIDのトピックを取得
   */
  getTopicById: (topicId: TopicId) => Promise<TopicDetail | null>;

  /**
   * フィルター条件でトピック一覧を取得
   */
  listTopics: (filter?: TopicListFilter) => Promise<TopicSummary[]>;

  /**
   * トピックを削除
   */
  deleteTopicById: (topicId: TopicId, requesterId: UserId) => Promise<void>;
}

/**
 * トピック管理ユースケース実装クラス
 */
export class TopicUseCaseImpl implements TopicUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly topicRepo: TopicRepository;

  constructor(transactionManager: TransactionManager, topicRepo: TopicRepository) {
    this.transactionManager = transactionManager;
    this.topicRepo = topicRepo;
  }

  async createTopic(input: CreateTopicInput): Promise<TopicId> {
    try {
      const topic = TopicModel.create({
        title: input.title,
        description: input.description,
        creatorId: input.creatorId,
      });

      await this.transactionManager.executeInTx(async (tx) => {
        await this.topicRepo.save(tx, topic);
      });

      return topic.id;
    } catch (error) {
      // バリデーションエラーなど個別処理が必要なエラーをチェック
      if (error instanceof TopicValidationError) {
        throw error;
      }
      // その他のエラーは一般的なErrorとしてスロー
      throw new Error("Failed to create topic", { cause: error });
    }
  }

  async updateTopic(input: UpdateTopicInput, requesterId: UserId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingTopic = await this.topicRepo.findById(tx, input.id);
        if (!existingTopic) {
          throw new TopicNotFoundError(`Topic not found: ${input.id}`);
        }

        // 権限チェック: 作成者のみが更新可能
        if (existingTopic.creatorId !== requesterId) {
          throw new TopicPermissionDeniedError(
            "Permission denied: Only the creator can update this topic",
          );
        }

        const updatedTopic = TopicModel.update(existingTopic, {
          title: input.title,
          description: input.description,
        });

        await this.topicRepo.save(tx, updatedTopic);
      });
    } catch (error) {
      // 個別にハンドリングが必要なエラーはそのまま再スロー
      if (error instanceof TopicNotFoundError || error instanceof TopicPermissionDeniedError) {
        throw error;
      }
      // その他のエラーは一般的なErrorとしてスロー
      throw new Error("Failed to update topic", { cause: error });
    }
  }

  async getTopicById(topicId: TopicId): Promise<TopicDetail | null> {
    try {
      const topic = await this.transactionManager.executeInTx(async (tx) => {
        return await this.topicRepo.findById(tx, topicId);
      });
      return topic; // TopicModel は TopicDetail と互換
    } catch (error) {
      throw new Error("Failed to get topic", { cause: error });
    }
  }

  async listTopics(filter?: TopicListFilter): Promise<TopicSummary[]> {
    try {
      const topics = await this.transactionManager.executeInTx(async (tx) => {
        return await this.topicRepo.findByFilter(tx, filter);
      });
      // description を除外してTopicSummaryに変換
      return topics.map((topic) => {
        const { description, ...summary } = topic;
        return summary;
      });
    } catch (error) {
      throw new Error("Failed to list topics", { cause: error });
    }
  }

  async deleteTopicById(topicId: TopicId, requesterId: UserId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const existingTopic = await this.topicRepo.findById(tx, topicId);
        if (!existingTopic) {
          throw new TopicNotFoundError(`Topic not found: ${topicId}`);
        }

        // 権限チェック: 作成者のみが削除可能
        if (existingTopic.creatorId !== requesterId) {
          throw new TopicPermissionDeniedError(
            "Permission denied: Only the creator can delete this topic",
          );
        }

        await this.topicRepo.delete(tx, topicId);
      });
    } catch (error) {
      // 個別にハンドリングが必要なエラーはそのまま再スロー
      if (error instanceof TopicNotFoundError || error instanceof TopicPermissionDeniedError) {
        throw error;
      }
      // その他のエラーは一般的なErrorとしてスロー
      throw new Error("Failed to delete topic", { cause: error });
    }
  }
}
