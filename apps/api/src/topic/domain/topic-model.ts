import { z } from "zod";
import { type UserId, UserId as UserIdFactory } from "../../user/domain/model";
import { TopicDomainError } from "./error";

const ErrCodes = TopicDomainError.codes;

/**
 * UserIdのカスタムZodスキーマ
 */
const userIdZodSchema = z
  .string()
  .min(1)
  .transform((val) => UserIdFactory.fromString(val));

/**
 * トピックID値オブジェクト
 */
export type TopicId = z.infer<typeof topicIdSchema>;

declare const topicIdBrand: unique symbol;

const topicIdSchema = z.string().min(1, "Topic ID cannot be empty").brand<typeof topicIdBrand>();

/**
 * TopicId値オブジェクトに関する操作とユーティリティ
 */
export const TopicId = {
  /**
   * 文字列からバリデーション付きでTopicIdを作成
   */
  fromString: (id: string): TopicId => {
    const validation = topicIdSchema.safeParse(id);
    if (!validation.success) {
      throw new TopicDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },
};

/**
 * トピックモデル
 */
export type TopicModel = Readonly<z.infer<typeof topicModelSchema>>;

/**
 * TopicModel作成用の入力型
 */
export type TopicModelInput = z.input<typeof topicModelSchema>;

declare const topicModelBrand: unique symbol;

const topicModelSchema = z
  .object({
    id: topicIdSchema,
    title: z.string().min(1, "Title is required").max(200, "Title must be 200 characters or less"),
    description: z.string().max(2000, "Description must be 2000 characters or less").optional(),
    creatorId: userIdZodSchema,
    createdAt: z.date(),
    updatedAt: z.date(),
  })
  .brand<typeof topicModelBrand>();

/**
 * TopicModelに関する操作とユーティリティ
 */
export const TopicModel = {
  /**
   * バリデーション付きでプレーンオブジェクトからTopicModelを作成
   */
  fromObject: (input: TopicModelInput): TopicModel => {
    const validation = topicModelSchema.safeParse(input);
    if (!validation.success) {
      throw new TopicDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },

  /**
   * 自動生成IDで新しいTopicModelを作成
   */
  create: (input: Omit<TopicModelInput, "id" | "createdAt" | "updatedAt">): TopicModel => {
    const now = new Date();
    const topicData = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    return TopicModel.fromObject(topicData);
  },

  /**
   * 既存TopicModelを更新
   */
  update: (
    topic: TopicModel,
    updates: Partial<Pick<TopicModelInput, "title" | "description">>,
  ): TopicModel => {
    const updatedData = {
      ...topic,
      ...updates,
      updatedAt: new Date(),
    };
    return TopicModel.fromObject(updatedData);
  },
};
