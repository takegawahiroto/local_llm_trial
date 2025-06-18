import { type UserId, UserId as UserIdFactory } from "@core/user/domain/model";
import { type ChatSessionId, ChatSessionId as ChatSessionIdFactory } from "./chat-session-model";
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
 * ChatSessionIdのカスタムZodスキーマ
 */
const chatSessionIdZodSchema = z
  .string()
  .min(1)
  .transform((val) => ChatSessionIdFactory.fromString(val));

/**
 * 対話メッセージID値オブジェクト
 */
export type ChatMessageId = z.infer<typeof chatMessageIdSchema>;

declare const chatMessageIdBrand: unique symbol;

const chatMessageIdSchema = z
  .string()
  .min(1, "Chat Message ID cannot be empty")
  .brand<typeof chatMessageIdBrand>();

/**
 * ChatMessageId値オブジェクトに関する操作とユーティリティ
 */
export const ChatMessageId = {
  /**
   * 文字列からバリデーション付きでChatMessageIdを作成
   */
  fromString: (id: string): ChatMessageId => {
    const validation = chatMessageIdSchema.safeParse(id);
    if (!validation.success) {
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },
};

/**
 * メッセージ送信者タイプ
 */
export type MessageSender = "HUMAN" | "AI";

/**
 * 対話メッセージモデル
 */
export type ChatMessageModel = Readonly<z.infer<typeof chatMessageModelSchema>>;

/**
 * ChatMessageModel作成用の入力型
 */
export type ChatMessageModelInput = z.input<typeof chatMessageModelSchema>;

declare const chatMessageModelBrand: unique symbol;

const chatMessageModelSchema = z
  .object({
    id: chatMessageIdSchema,
    sessionId: chatSessionIdZodSchema,
    userId: userIdZodSchema,
    sender: z.enum(["HUMAN", "AI"]),
    content: z.string().max(10000, "Message content must be 10000 characters or less"),
    createdAt: z.date(),
  })
  .brand<typeof chatMessageModelBrand>();

/**
 * ChatMessageModelに関する操作とユーティリティ
 */
export const ChatMessageModel = {
  /**
   * バリデーション付きでプレーンオブジェクトからChatMessageModelを作成
   */
  fromObject: (input: ChatMessageModelInput): ChatMessageModel => {
    const validation = chatMessageModelSchema.safeParse(input);
    if (!validation.success) {
      // 特定のバリデーションエラーを確認して適切なエラーコードを設定
      const issues = validation.error.issues;
      for (const issue of issues) {
        if (issue.path.includes("content") && issue.code === "too_big") {
          throw new ChatValidationError(
            "Message content exceeds maximum length of 10000 characters",
          );
        }
      }
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },

  /**
   * 人間メッセージを作成
   */
  createHumanMessage: (
    input: Pick<ChatMessageModelInput, "sessionId" | "userId" | "content">,
  ): ChatMessageModel => {
    const messageData = {
      ...input,
      id: crypto.randomUUID(),
      sender: "HUMAN" as const,
      createdAt: new Date(),
    };
    return ChatMessageModel.fromObject(messageData);
  },

  /**
   * AIメッセージを作成
   */
  createAIMessage: (
    input: Pick<ChatMessageModelInput, "sessionId" | "userId" | "content">,
  ): ChatMessageModel => {
    const messageData = {
      ...input,
      id: crypto.randomUUID(),
      sender: "AI" as const,
      createdAt: new Date(),
    };
    return ChatMessageModel.fromObject(messageData);
  },

  /**
   * メッセージ内容の長さをバリデーション
   */
  validateContentLength: (content: string): void => {
    if (content.length > 10000) {
      throw new ChatValidationError("Message content exceeds maximum length of 10000 characters");
    }
  },
};
