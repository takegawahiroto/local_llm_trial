import type { TransactionManager } from "@api/shared";
import { UserId, UserNotFoundError, type UserUseCase } from "@api/user";
import { DocumentId, DocumentNotFoundError, type DocumentManagementUseCase } from "@api/document";

import {
  ChatSessionId,
  type ChatSessionModel,
  type ChatSessionSummary,
} from "../domain/chat-session-model";
import { ChatSessionModel as ChatSessionModelFactory } from "../domain/chat-session-model";
import type { ChatSessionRepository, ChatMessageRepository } from "../domain/repository";
import { ChatSessionNotFoundError, ChatSessionPermissionDeniedError } from "../errors";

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
    private readonly userUseCase: UserUseCase,
    private readonly documentManagementUseCase: DocumentManagementUseCase,
  ) {}

  async createChatSession(input: CreateChatSessionInput): Promise<string> {
    try {
      const chatSessionId = await this.transactionManager.executeInTx(async (tx) => {
        const userId = UserId.fromString(input.userId);
        const documentId = DocumentId.fromString(input.documentId);

        // ユーザーの存在確認
        const user = await this.userUseCase.getUser(userId);
        if (!user) {
          throw new UserNotFoundError(`User not found: ${input.userId}`);
        }

        // ドキュメントの存在確認
        const document = await this.documentManagementUseCase.getDocumentById(documentId);
        if (!document) {
          throw new DocumentNotFoundError(`Document not found: ${input.documentId}`);
        }

        // 対話セッション作成
        const chatSession = ChatSessionModelFactory.create({
          userId,
          documentId,
        });

        await this.chatSessionRepo.save(tx, chatSession);

        return chatSession.id as string;
      });

      return chatSessionId;
    } catch (error) {
      if (error instanceof DocumentNotFoundError || error instanceof UserNotFoundError) {
        throw error;
      }
      throw new Error("Failed to create chat session", { cause: error });
    }
  }

  async listChatSessions(userId?: string): Promise<ChatSessionSummary[]> {
    try {
      const userIdObj = userId ? UserId.fromString(userId) : undefined;

      const sessions = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepo.findSummariesByUserId(tx, userIdObj);
      });

      return sessions;
    } catch (error) {
      throw new Error("Failed to list chat sessions", { cause: error });
    }
  }

  async getChatSessions(userId: string, documentId: string): Promise<ChatSessionModel[]> {
    try {
      const userIdObj = UserId.fromString(userId);
      const documentIdObj = DocumentId.fromString(documentId);

      const sessions = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatSessionRepo.findByUserIdAndDocumentId(tx, userIdObj, documentIdObj);
      });

      return sessions;
    } catch (error) {
      throw new Error("Failed to get chat sessions", { cause: error });
    }
  }

  async deleteChatSession(sessionId: string, requesterId: string): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        const sessionIdObj = ChatSessionId.fromString(sessionId);
        const requesterIdObj = UserId.fromString(requesterId);

        // 対話セッションの存在確認
        const session = await this.chatSessionRepo.findById(tx, sessionIdObj);
        if (!session) {
          throw new ChatSessionNotFoundError(`Chat session not found: ${sessionId}`);
        }

        // 権限チェック
        if (session.userId !== (requesterIdObj as string)) {
          throw new ChatSessionPermissionDeniedError(
            `Permission denied for chat session: ${sessionId}`,
          );
        }

        // 関連メッセージを削除
        await this.chatMessageRepo.deleteBySessionId(tx, sessionIdObj);

        // セッションを削除
        await this.chatSessionRepo.delete(tx, sessionIdObj);
      });
    } catch (error) {
      if (
        error instanceof ChatSessionNotFoundError ||
        error instanceof ChatSessionPermissionDeniedError
      ) {
        throw error;
      }
      throw new Error("Failed to delete chat session", { cause: error });
    }
  }
}
