import { type TransactionManager, throwIfCustomError } from "@shared";
import {
  type ChatMessageRepository,
  ChatSessionId,
  ChatSessionModel,
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  type ChatSessionRepository,
  type ChatSessionSummary,
} from "@/domain/chat";
import { DocumentId, DocumentNotFoundError, type DocumentRepository } from "@/domain/document";
import { UserId, UserNotFoundError, type UserRepository } from "@/domain/user";

/**
 * 対話セッション作成用入力データ
 */
export type CreateChatSessionInput = {
  userId: string;
  documentId: string;
};

/**
 * 対話セッション管理ユースケースインターフェース
 */
export interface ChatSessionUseCase {
  /**
   * 対話セッション作成
   */
  createChatSession: (input: CreateChatSessionInput) => Promise<string>;

  /**
   * 対話セッション一覧取得
   */
  listChatSessions: (userId?: string) => Promise<ChatSessionSummary[]>;

  /**
   * 対話セッション取得
   */
  getChatSessions: (userId: string, documentId: string) => Promise<ChatSessionModel[]>;

  /**
   * 対話セッション削除
   */
  deleteChatSession: (sessionId: string, requesterId: string) => Promise<void>;
}

/**
 * 対話セッション管理ユースケース実装クラス
 */
export class ChatSessionUseCaseImpl implements ChatSessionUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly chatSessionRepo: ChatSessionRepository,
    private readonly chatMessageRepo: ChatMessageRepository,
    private readonly documentRepo: DocumentRepository,
    private readonly userRepo: UserRepository,
  ) {}

  async createChatSession(input: CreateChatSessionInput): Promise<string> {
    try {
      const userId = UserId.fromString(input.userId);
      const documentId = DocumentId.fromString(input.documentId);

      await this.transactionManager.executeInTx(async (tx) => {
        // ユーザーの存在確認
        const user = await this.userRepo.getUserById(tx, userId);
        if (!user) {
          throw new UserNotFoundError(`User not found: ${input.userId}`);
        }

        // ドキュメントの存在確認
        const document = await this.documentRepo.findById(tx, documentId);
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
        await this.chatSessionRepo.save(tx, chatSession);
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
        return await this.chatSessionRepo.findSummariesByUserId(tx, userIdObj);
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
        return await this.chatSessionRepo.findByUserIdAndDocumentId(tx, userIdObj, documentIdObj);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get chat sessions", { cause: error });
    }
  }

  async deleteChatSession(sessionId: string, requesterId: string): Promise<void> {
    try {
      const sessionIdObj = ChatSessionId.fromString(sessionId);
      const requesterIdObj = UserId.fromString(requesterId);

      // 対話セッションの存在確認
      const session = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepo.findById(tx, sessionIdObj);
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

      this.transactionManager.executeInTx(async (tx) => {
        // 関連メッセージを削除
        await this.chatMessageRepo.deleteBySessionId(tx, sessionIdObj);

        // セッションを削除
        await this.chatSessionRepo.delete(tx, sessionIdObj);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }
}
