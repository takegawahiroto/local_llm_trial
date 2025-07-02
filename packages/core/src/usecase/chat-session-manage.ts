import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
import {
  type ChatMessageRepository,
  ChatSessionId,
  ChatSessionModel,
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  type ChatSessionRepository,
  type ChatSessionSummary,
} from "../domain/chat/index.js";
import {
  DocumentId,
  DocumentNotFoundError,
  type DocumentRepository,
} from "../domain/document/index.js";
import { UserId, UserNotFoundError, type UserRepository } from "../domain/user/index.js";

/**
 * 対話セッション作成用入力データのzodスキーマ
 */
export const CreateChatSessionInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
  documentId: z.string().min(1, "Document ID is required"),
});

/**
 * 対話セッション作成用入力データ
 */
export type CreateChatSessionInput = z.infer<typeof CreateChatSessionInputSchema>;

/**
 * 対話セッション一覧取得用入力データのzodスキーマ
 */
export const ListChatSessionsInputSchema = z.object({
  userId: z.string().min(1, "User ID is required").optional(),
});

/**
 * 対話セッション一覧取得用入力データ
 */
export type ListChatSessionsInput = z.infer<typeof ListChatSessionsInputSchema>;

/**
 * 対話セッション取得用入力データのzodスキーマ
 */
export const GetChatSessionsInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
  documentId: z.string().min(1, "Document ID is required"),
});

/**
 * 対話セッション取得用入力データ
 */
export type GetChatSessionsInput = z.infer<typeof GetChatSessionsInputSchema>;

/**
 * 対話セッション削除用入力データのzodスキーマ
 */
export const DeleteChatSessionInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  requesterId: z.string().min(1, "Requester ID is required"),
});

/**
 * 対話セッション削除用入力データ
 */
export type DeleteChatSessionInput = z.infer<typeof DeleteChatSessionInputSchema>;

/**
 * 対話セッションステータス更新用入力データのzodスキーマ
 */
export const UpdateChatSessionStatusInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  status: z.enum(["READY", "PROCESSING"]),
});

/**
 * 対話セッションステータス更新用入力データ
 */
export type UpdateChatSessionStatusInput = z.infer<typeof UpdateChatSessionStatusInputSchema>;

/**
 * ユーザーの有効セッション一覧取得用入力データのzodスキーマ
 */
export const GetUserActiveSessionsInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
});

/**
 * ユーザーの有効セッション一覧取得用入力データ
 */
export type GetUserActiveSessionsInput = z.infer<typeof GetUserActiveSessionsInputSchema>;

/**
 * 対話セッション管理ユースケース
 */
export class ChatSessionUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly chatSessionRepository: ChatSessionRepository;
  private readonly chatMessageRepository: ChatMessageRepository;
  private readonly documentRepository: DocumentRepository;
  private readonly userRepository: UserRepository;

  constructor(deps: {
    transactionManager: TransactionManager;
    chatSessionRepository: ChatSessionRepository;
    chatMessageRepository: ChatMessageRepository;
    documentRepository: DocumentRepository;
    userRepository: UserRepository;
  }) {
    this.transactionManager = deps.transactionManager;
    this.chatSessionRepository = deps.chatSessionRepository;
    this.chatMessageRepository = deps.chatMessageRepository;
    this.documentRepository = deps.documentRepository;
    this.userRepository = deps.userRepository;
  }

  async createChatSession(input: CreateChatSessionInput): Promise<string> {
    try {
      const userId = UserId.fromString(input.userId);
      const documentId = DocumentId.fromString(input.documentId);

      await this.transactionManager.executeInTx(async (tx) => {
        // ユーザーの存在確認
        const user = await this.userRepository.getUserById(tx, userId);
        if (!user) {
          throw new UserNotFoundError(`User not found: ${input.userId}`);
        }

        // ドキュメントの存在確認
        const document = await this.documentRepository.findById(tx, documentId);
        if (!document) {
          throw new DocumentNotFoundError(`Document not found: ${input.documentId}`);
        }

        if (document.ownerId !== userId) {
          throw new ChatSessionPermissionDeniedError(
            `Document ${input.documentId} does not belong to user ${input.userId}`,
          );
        }
      });

      // 対話セッション作成
      const chatSession = ChatSessionModel.create({
        userId,
        documentId,
      });

      await this.transactionManager.executeInTx(async (tx) => {
        await this.chatSessionRepository.save(tx, chatSession);
      });
      return chatSession.id;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to create chat session", { cause: error });
    }
  }

  async listChatSessions(input: ListChatSessionsInput = {}): Promise<ChatSessionSummary[]> {
    try {
      const validatedInput = ListChatSessionsInputSchema.parse(input);
      const userIdObj = validatedInput.userId
        ? UserId.fromString(validatedInput.userId)
        : undefined;
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepository.findSummariesByUserId(tx, userIdObj);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to list chat sessions", { cause: error });
    }
  }

  async getChatSessions(input: GetChatSessionsInput): Promise<ChatSessionModel[]> {
    try {
      const validatedInput = GetChatSessionsInputSchema.parse(input);
      const userIdObj = UserId.fromString(validatedInput.userId);
      const documentIdObj = DocumentId.fromString(validatedInput.documentId);

      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepository.findByUserIdAndDocumentId(
          tx,
          userIdObj,
          documentIdObj,
        );
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get chat sessions", { cause: error });
    }
  }

  async getOrCreateChatSession(input: CreateChatSessionInput): Promise<string> {
    try {
      const userId = UserId.fromString(input.userId);
      const documentId = DocumentId.fromString(input.documentId);

      // 既存のセッションを検索
      const existingSessions = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepository.findByUserIdAndDocumentId(tx, userId, documentId);
      });

      // 既存のセッションがある場合は最新のものを返す（作成日時でソート）
      if (existingSessions.length > 0) {
        const latestSession = existingSessions.reduce((latest, current) =>
          current.createdAt > latest.createdAt ? current : latest,
        );
        return latestSession.id;
      }

      // 既存のセッションがない場合は新規作成
      return await this.createChatSession(input);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get or create chat session", { cause: error });
    }
  }

  async deleteChatSession(input: DeleteChatSessionInput): Promise<void> {
    try {
      const validatedInput = DeleteChatSessionInputSchema.parse(input);
      const sessionIdObj = ChatSessionId.fromString(validatedInput.sessionId);
      const requesterIdObj = UserId.fromString(validatedInput.requesterId);

      // 対話セッションの存在確認
      const session = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepository.findById(tx, sessionIdObj);
      });
      if (!session) {
        throw new ChatSessionNotFoundError(`Chat session not found: ${validatedInput.sessionId}`);
      }

      // 権限チェック
      if (session.userId !== (requesterIdObj as string)) {
        throw new ChatSessionPermissionDeniedError(
          `Permission denied for chat session: ${validatedInput.sessionId}`,
        );
      }

      await this.transactionManager.executeInTx(async (tx) => {
        // 関連メッセージを削除
        await this.chatMessageRepository.deleteBySessionId(tx, sessionIdObj);

        // セッションを削除
        await this.chatSessionRepository.delete(tx, sessionIdObj);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }

  async updateChatSessionStatus(input: UpdateChatSessionStatusInput): Promise<void> {
    try {
      const validatedInput = UpdateChatSessionStatusInputSchema.parse(input);
      const sessionIdObj = ChatSessionId.fromString(validatedInput.sessionId);

      await this.transactionManager.executeInTx(async (tx) => {
        await this.chatSessionRepository.updateStatus(tx, sessionIdObj, validatedInput.status);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to update chat session status", { cause: error });
    }
  }

  async getUserActiveSessions(input: GetUserActiveSessionsInput): Promise<ChatSessionModel[]> {
    try {
      const validatedInput = GetUserActiveSessionsInputSchema.parse(input);
      const userIdObj = UserId.fromString(validatedInput.userId);

      return await this.transactionManager.executeInTx(async (tx) => {
        // ユーザーの存在確認
        const user = await this.userRepository.getUserById(tx, userIdObj);
        if (!user) {
          throw new UserNotFoundError(`User not found: ${validatedInput.userId}`);
        }

        // 全ての対話セッション概要を取得
        const summaries = await this.chatSessionRepository.findSummariesByUserId(tx, userIdObj);

        // 各セッションの詳細情報を取得（statusを含む）
        const sessions: ChatSessionModel[] = [];
        for (const summary of summaries) {
          const sessionId = ChatSessionId.fromString(summary.id);
          const session = await this.chatSessionRepository.findById(tx, sessionId);
          if (session && !session.deleted) {
            sessions.push(session);
          }
        }

        return sessions;
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get user active sessions", { cause: error });
    }
  }
}
