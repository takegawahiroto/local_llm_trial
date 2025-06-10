import { type UserId, UserId as UserIdFactory } from "@api/user/domain/model";
import { type DocumentId, DocumentId as DocumentIdFactory } from "@api/document/domain/document-model";
import { z } from "zod";
import { ChatValidationError } from "../errors";

/**
 * UserIdのカスタムZodスキーマ
 */
const userIdZodSchema = z
  .string()
  .min(1)
  .transform((val) => UserIdFactory.fromString(val));

/**
 * DocumentIdのカスタムZodスキーマ
 */
const documentIdZodSchema = z
  .string()
  .min(1)
  .transform((val) => DocumentIdFactory.fromString(val));

/**
 * 対話セッションID値オブジェクト
 */
export type ChatSessionId = z.infer<typeof chatSessionIdSchema>;

declare const chatSessionIdBrand: unique symbol;

const chatSessionIdSchema = z
  .string()
  .min(1, "Chat Session ID cannot be empty")
  .brand<typeof chatSessionIdBrand>();

/**
 * ChatSessionId値オブジェクトに関する操作とユーティリティ
 */
export const ChatSessionId = {
  /**
   * 文字列からバリデーション付きでChatSessionIdを作成
   */
  fromString: (id: string): ChatSessionId => {
    const validation = chatSessionIdSchema.safeParse(id);
    if (!validation.success) {
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },
};

/**
 * 対話セッションモデル
 */
export type ChatSessionModel = Readonly<z.infer<typeof chatSessionModelSchema>>;

/**
 * ChatSessionModel作成用の入力型
 */
export type ChatSessionModelInput = z.input<typeof chatSessionModelSchema>;

declare const chatSessionModelBrand: unique symbol;

const chatSessionModelSchema = z
  .object({
    id: chatSessionIdSchema,
    userId: userIdZodSchema,
    documentId: documentIdZodSchema,
    deleted: z.boolean().default(false),
    lastUpdatedAt: z.date(),
    createdAt: z.date(),
  })
  .brand<typeof chatSessionModelBrand>();

/**
 * ChatSessionModelに関する操作とユーティリティ
 */
export const ChatSessionModel = {
  /**
   * バリデーション付きでプレーンオブジェクトからChatSessionModelを作成
   */
  fromObject: (input: ChatSessionModelInput): ChatSessionModel => {
    const validation = chatSessionModelSchema.safeParse(input);
    if (!validation.success) {
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },

  /**
   * 自動生成IDで新しいChatSessionModelを作成
   */
  create: (
    input: Pick<ChatSessionModelInput, "userId" | "documentId">,
  ): ChatSessionModel => {
    const now = new Date();
    const sessionData = {
      ...input,
      id: crypto.randomUUID(),
      deleted: false,
      lastUpdatedAt: now,
      createdAt: now,
    };
    return ChatSessionModel.fromObject(sessionData);
  },

  /**
   * 最終更新日時を更新
   */
  updateLastUpdatedAt: (session: ChatSessionModel): ChatSessionModel => {
    const updatedData = {
      ...session,
      lastUpdatedAt: new Date(),
    };
    return ChatSessionModel.fromObject(updatedData);
  },

  /**
   * セッションを削除状態に変更
   */
  markAsDeleted: (session: ChatSessionModel): ChatSessionModel => {
    const updatedData = {
      ...session,
      deleted: true,
      lastUpdatedAt: new Date(),
    };
    return ChatSessionModel.fromObject(updatedData);
  },
};

/**
 * 対話セッション概要情報
 */
export type ChatSessionSummary = {
  id: string;
  userId: string;
  documentId: string;
};