import { z } from "zod";
import { DocumentId } from "../document/index.js";
import { UserId } from "../user/index.js";
import { ChatValidationError } from "./error.js";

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
 * メッセージ送信者タイプ
 */
export type MessageSender = "HUMAN" | "AI";

/**
 * チャットセッションステータス
 */
export type ChatSessionStatus = "READY" | "PROCESSING";

/**
 * 対話メッセージモデル
 */
export type ChatMessageModel = Readonly<z.infer<typeof chatMessageModelSchema>>;

/**
 * ChatMessageModel作成用の入力型
 */
export type ChatMessageModelInput = z.input<typeof chatMessageModelSchema>;

const chatMessageModelSchema = z
  .object({
    id: chatMessageIdSchema,
    sessionId: chatSessionIdSchema,
    userId: z.string().transform((val) => UserId.fromString(val)),
    sender: z.enum(["HUMAN", "AI"]),
    content: z.string().max(10000, "Message content must be 10000 characters or less"),
    createdAt: z.date(),
  })
  .brand<"ChatMessageModel">();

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

/**
 * メッセージ内容値オブジェクト
 */
export type MessageContent = z.infer<typeof messageContentSchema>;

declare const messageContentBrand: unique symbol;

const messageContentSchema = z
  .string()
  .max(10000, "Message content exceeds maximum length of 10000 characters")
  .brand<typeof messageContentBrand>();

/**
 * MessageContentに関する操作とユーティリティ
 */
export const MessageContent = {
  /**
   * 文字列からバリデーション付きでMessageContentを作成
   */
  fromString: (content: string): MessageContent => {
    const validation = messageContentSchema.safeParse(content);
    if (!validation.success) {
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },

  /**
   * MessageContentを文字列に変換
   */
  toString: (content: MessageContent): string => {
    return content as string;
  },

  /**
   * 最大文字数制限を取得
   */
  getMaxLength: (): number => {
    return 10000;
  },
};

/**
 * ページ番号値オブジェクト
 */
export type PageNumber = z.infer<typeof pageNumberSchema>;

declare const pageNumberBrand: unique symbol;

const pageNumberSchema = z
  .number()
  .int("Page number must be an integer")
  .min(1, "Page number must be a positive integer")
  .brand<typeof pageNumberBrand>();

/**
 * PageNumberに関する操作とユーティリティ
 */
export const PageNumber = {
  /**
   * 数値からバリデーション付きでPageNumberを作成
   */
  fromNumber: (pageNumber: number): PageNumber => {
    const validation = pageNumberSchema.safeParse(pageNumber);
    if (!validation.success) {
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },

  /**
   * PageNumberを数値に変換
   */
  toNumber: (pageNumber: PageNumber): number => {
    return pageNumber as number;
  },

  /**
   * 最小値を取得
   */
  getMinValue: (): number => {
    return 1;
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
    userId: z.string().transform((val) => UserId.fromString(val)),
    documentId: z.string().transform((val) => DocumentId.fromString(val)),
    deleted: z.boolean().default(false),
    status: z.enum(["READY", "PROCESSING"]).default("READY"),
    lastStatusUpdated: z.date(),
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
  create: (input: Pick<ChatSessionModelInput, "userId" | "documentId">): ChatSessionModel => {
    const now = new Date();
    const sessionData = {
      ...input,
      id: crypto.randomUUID(),
      deleted: false,
      status: "READY" as const,
      lastStatusUpdated: now,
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

  /**
   * セッションステータスを更新
   */
  updateStatus: (session: ChatSessionModel, status: ChatSessionStatus): ChatSessionModel => {
    const now = new Date();
    const updatedData = {
      ...session,
      status,
      lastStatusUpdated: now,
      lastUpdatedAt: now,
    };
    return ChatSessionModel.fromObject(updatedData);
  },

  /**
   * セッションをPROCESSING状態に変更
   */
  markAsProcessing: (session: ChatSessionModel): ChatSessionModel => {
    return ChatSessionModel.updateStatus(session, "PROCESSING");
  },

  /**
   * セッションをREADY状態に変更
   */
  markAsReady: (session: ChatSessionModel): ChatSessionModel => {
    return ChatSessionModel.updateStatus(session, "READY");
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

/**
 * テキスト補正コンテキスト値オブジェクト
 */
export type CorrectionContext = z.infer<typeof correctionContextSchema>;

declare const correctionContextBrand: unique symbol;

const correctionContextSchema = z
  .object({
    lastMessages: z.array(z.string()).max(100, "Last messages must be 100 items or less"),
    documentContent: z
      .string()
      .max(10000, "Document content exceeds maximum length of 10000 characters"),
  })
  .brand<typeof correctionContextBrand>();

/**
 * CorrectionContextに関する操作とユーティリティ
 */
export const CorrectionContext = {
  /**
   * プレーンオブジェクトからバリデーション付きでCorrectionContextを作成
   */
  fromObject: (input: { lastMessages: string[]; documentContent: string }): CorrectionContext => {
    const validation = correctionContextSchema.safeParse(input);
    if (!validation.success) {
      throw new ChatValidationError(validation.error.message);
    }
    return validation.data;
  },

  /**
   * 最大メッセージ数制限を取得
   */
  getMaxMessagesCount: (): number => {
    return 100;
  },

  /**
   * 最大ドキュメント文字数制限を取得
   */
  getMaxDocumentContentLength: (): number => {
    return 10000;
  },
};
