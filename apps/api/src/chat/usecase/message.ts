import type { TransactionManager } from "@api/shared";
import { UserId } from "@api/user";

import {
  ChatSessionId as ChatSessionIdFactory,
  ChatSessionModel as ChatSessionModelClass,
} from "../domain/chat-session-model";
import {
  ChatMessageModel,
  type ChatMessageModel as ChatMessageModelType,
} from "../domain/chat-message-model";
import type { ChatSessionRepository, ChatMessageRepository } from "../domain/repository";
import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  ChatValidationError,
  AIModuleCommunicationError,
  MessageCorrectionError,
} from "../errors";

/**
 * メッセージ送信用入力データ
 */
export type SendMessageInput = {
  sessionId: string;
  userId: string;
  humanMessage: string;
};

/**
 * メッセージ補正用入力データ
 */
export type CorrectMessageInput = {
  userId: string;
  message: string;
  context: {
    lastMessages: string[];
    documentContent: string;
  };
};

import type { ConversationPort, MessageCorrectionPort, PageContentInfo } from "./ports";

/**
 * ページ内容取得用入力データ
 */
export type GetPageContentInput = {
  userId: string;
  documentId: string;
  sessionId: string;
};

/**
 * 対話メッセージ管理ユースケースインターフェース
 */
export interface ChatMessageUseCase {
  /**
   * 人間メッセージ送信/AI応答受信
   */
  sendMessage: (input: SendMessageInput) => Promise<string>;

  /**
   * 人間メッセージの補正
   */
  correctMessage: (input: CorrectMessageInput) => Promise<string>;

  /**
   * セッションのメッセージ一覧取得
   */
  getMessagesBySessionId: (sessionId: string) => Promise<ChatMessageModelType[]>;

  /**
   * 対話セッション対象ページ取得
   */
  getPageContent: (input: GetPageContentInput) => Promise<PageContentInfo>;
}

/**
 * 対話メッセージ管理ユースケース実装クラス
 */
export class ChatMessageUseCaseImpl implements ChatMessageUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly chatSessionRepo: ChatSessionRepository,
    private readonly chatMessageRepo: ChatMessageRepository,
    private readonly conversationPort: ConversationPort,
    private readonly messageCorrectionPort: MessageCorrectionPort,
  ) {}

  async sendMessage(input: SendMessageInput): Promise<string> {
    try {
      // 入力値のバリデーション
      if (!input.sessionId || !input.userId) {
        throw new ChatValidationError("Session ID and User ID are required");
      }

      if (input.humanMessage.length > 10000) {
        throw new ChatValidationError("Message content exceeds maximum length of 10000 characters");
      }

      const aiResponse = await this.transactionManager.executeInTx(async (tx) => {
        const sessionIdObj = ChatSessionIdFactory.fromString(input.sessionId);
        const userIdObj = UserId.fromString(input.userId);

        // 対話セッションの存在確認と権限チェック
        const session = await this.chatSessionRepo.findById(tx, sessionIdObj);
        if (!session) {
          throw new ChatSessionNotFoundError(`Chat session not found: ${input.sessionId}`);
        }

        if (session.userId !== (userIdObj as string)) {
          throw new ChatSessionPermissionDeniedError(
            `Permission denied for chat session: ${input.sessionId}`,
          );
        }

        // 対話ポートに人間メッセージを送信してAI応答を取得
        let aiResponseContent: string;
        try {
          aiResponseContent = await this.conversationPort.sendMessage(
            input.sessionId,
            input.humanMessage,
          );
        } catch (error) {
          throw new AIModuleCommunicationError("Failed to communicate with conversation port", {
            cause: error,
          });
        }

        // 人間メッセージを保存
        const humanMessage = ChatMessageModel.createHumanMessage({
          sessionId: sessionIdObj,
          userId: userIdObj,
          content: input.humanMessage,
        });
        await this.chatMessageRepo.save(tx, humanMessage);

        // AI応答メッセージを保存
        const aiMessage = ChatMessageModel.createAIMessage({
          sessionId: sessionIdObj,
          userId: userIdObj,
          content: aiResponseContent,
        });
        await this.chatMessageRepo.save(tx, aiMessage);

        // 対話セッションの最終更新日時を更新
        const updatedSession = ChatSessionModelClass.updateLastUpdatedAt(session);
        await this.chatSessionRepo.save(tx, updatedSession);

        return aiResponseContent;
      });

      return aiResponse;
    } catch (error) {
      if (
        error instanceof ChatValidationError ||
        error instanceof ChatSessionNotFoundError ||
        error instanceof ChatSessionPermissionDeniedError ||
        error instanceof AIModuleCommunicationError
      ) {
        throw error;
      }
      throw new Error("Failed to send message", { cause: error });
    }
  }

  async correctMessage(input: CorrectMessageInput): Promise<string> {
    try {
      // 入力値のバリデーション
      if (!input.userId || !input.message) {
        throw new ChatValidationError("User ID and message are required");
      }

      if (input.message.length > 10000) {
        throw new ChatValidationError("Message content exceeds maximum length of 10000 characters");
      }

      if (input.context.lastMessages.length > 100) {
        throw new ChatValidationError("Last messages must be 100 items or less");
      }

      if (input.context.documentContent.length > 10000) {
        throw new ChatValidationError(
          "Document content exceeds maximum length of 10000 characters",
        );
      }

      // メッセージ補正を実行
      let correctedMessage: string;
      try {
        correctedMessage = await this.messageCorrectionPort.correctMessage(
          input.message,
          input.context,
        );
      } catch (error) {
        throw new MessageCorrectionError("Failed to correct message", { cause: error });
      }

      // TODO: 補正処理の入出力をログ保存（ここではスキップ）

      return correctedMessage;
    } catch (error) {
      if (error instanceof ChatValidationError || error instanceof MessageCorrectionError) {
        throw error;
      }
      throw new Error("Failed to correct message", { cause: error });
    }
  }

  async getMessagesBySessionId(sessionId: string): Promise<ChatMessageModelType[]> {
    try {
      const sessionIdObj = ChatSessionIdFactory.fromString(sessionId);

      const messages = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatMessageRepo.findBySessionId(tx, sessionIdObj);
      });

      return messages;
    } catch (error) {
      throw new Error("Failed to get messages by session ID", { cause: error });
    }
  }

  async getPageContent(input: GetPageContentInput): Promise<PageContentInfo> {
    try {
      // 入力値のバリデーション
      if (!input.sessionId || !input.documentId || !input.userId) {
        throw new ChatValidationError("Session ID, Document ID, and User ID are required");
      }

      const pageContent = await this.transactionManager.executeInTx(async (tx) => {
        const sessionIdObj = ChatSessionIdFactory.fromString(input.sessionId);

        // 対話セッションの存在確認
        const session = await this.chatSessionRepo.findById(tx, sessionIdObj);
        if (!session) {
          throw new ChatSessionNotFoundError(`Chat session not found: ${input.sessionId}`);
        }

        // 削除されたセッションの情報は取得不可
        if (session.deleted) {
          throw new ChatSessionNotFoundError("Cannot get page content from deleted session");
        }

        // 対話ポートにページ情報取得リクエストを送信
        try {
          return await this.conversationPort.getPageContent(
            input.userId,
            input.sessionId,
            input.documentId,
          );
        } catch (error) {
          throw new AIModuleCommunicationError("Failed to get page content", { cause: error });
        }
      });

      return pageContent;
    } catch (error) {
      if (
        error instanceof ChatValidationError ||
        error instanceof ChatSessionNotFoundError ||
        error instanceof AIModuleCommunicationError
      ) {
        throw error;
      }
      throw new Error("Failed to get page content", { cause: error });
    }
  }
}
