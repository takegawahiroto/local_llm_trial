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

  async listChatSessions(userId?: string): Promise<ChatSessionSummary[]> {
    try {
      const userIdObj = userId ? UserId.fromString(userId) : undefined;
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepository.findSummariesByUserId(tx, userIdObj);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to list chat sessions", { cause: error });
    }
  }

  async getChatSessions(userId: string, documentId: string): Promise<ChatSessionModel[]> {
    try {
      const userIdObj = UserId.fromString(userId);
      const documentIdObj = DocumentId.fromString(documentId);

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

  async deleteChatSession(sessionId: string, requesterId: string): Promise<void> {
    try {
      const sessionIdObj = ChatSessionId.fromString(sessionId);
      const requesterIdObj = UserId.fromString(requesterId);

      // 対話セッションの存在確認
      const session = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepository.findById(tx, sessionIdObj);
      });
      if (!session) {
        throw new ChatSessionNotFoundError(`Chat session not found: ${sessionId}`);
      }

      // 権限チェック
      if (session.userId !== (requesterIdObj as string)) {
        throw new ChatSessionPermissionDeniedError(
          `Permission denied for chat session: ${sessionId}`,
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
}
