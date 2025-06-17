import { throwIfCustomError, type TransactionManager } from "@core/shared";
import { UserId } from "@core/user";
import { DocumentId } from "@core/document";
import { ChatSessionId as ChatSessionIdFactory } from "../domain/chat-session-model";
import type { ChatSessionRepository } from "../domain/repository";
import type { ContextManagementPort, SelectablePageInfo } from "./ports";
import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  ChatValidationError,
  AIModuleCommunicationError,
} from "../errors";

/**
 * ページ選択用入力データ
 */
export type SelectPageInput = {
  userId: string;
  sessionId: string;
  pageNumber: number;
};

/**
 * 選択可能ページ一覧取得用入力データ
 */
export type GetSelectablePagesInput = {
  userId: string;
  sessionId: string;
};

/**
 * 対話コンテキスト管理ユースケースインターフェース
 */
export interface ChatContextUseCase {
  /**
   * 対話セッション対象ページ選択
   */
  selectPage: (input: SelectPageInput) => Promise<void>;

  /**
   * 対話セッション対象選択可能ページ一覧取得
   */
  getSelectablePages: (input: GetSelectablePagesInput) => Promise<SelectablePageInfo[]>;

  /**
   * チャット概要取得
   */
  getChatSummary: (sessionId: string) => Promise<string>;

  /**
   * チャット準備指示
   */
  prepareChatSession: (sessionId: string) => Promise<void>;

  /**
   * チャット準備状況確認
   */
  checkChatPreparationStatus: (sessionId: string) => Promise<boolean>;
}

/**
 * 対話コンテキスト管理ユースケース実装クラス
 */
export class ChatContextUseCaseImpl implements ChatContextUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly chatSessionRepo: ChatSessionRepository,
    private readonly contextManagementPort: ContextManagementPort,
  ) {}

  async selectPage(input: SelectPageInput): Promise<void> {
    try {
      // 入力値のバリデーション
      if (!input.sessionId || !input.userId) {
        throw new ChatValidationError("Session ID, and User ID are required");
      }

      if (!Number.isInteger(input.pageNumber) || input.pageNumber < 1) {
        throw new ChatValidationError("Page number must be a positive integer");
      }

      await this.transactionManager.executeInTx(async (tx) => {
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

        // コンテキスト管理ポートにページ選択リクエストを送信
        try {
          await this.contextManagementPort.selectPages(
            input.userId,
            input.sessionId,
            session.documentId,
            [input.pageNumber],
          );
        } catch (error) {
          throw new AIModuleCommunicationError("Failed to select page", { cause: error });
        }
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to select page", { cause: error });
    }
  }

  async getSelectablePages(input: GetSelectablePagesInput): Promise<SelectablePageInfo[]> {
    try {
      // 入力値のバリデーション
      if (!input.sessionId || !input.userId) {
        throw new ChatValidationError("Session ID, Document ID, and User ID are required");
      }

      const selectablePages = await this.transactionManager.executeInTx(async (tx) => {
        const sessionIdObj = ChatSessionIdFactory.fromString(input.sessionId);

        // 対話セッションの存在確認
        const session = await this.chatSessionRepo.findById(tx, sessionIdObj);
        if (!session) {
          throw new ChatSessionNotFoundError(`Chat session not found: ${input.sessionId}`);
        }

        // 削除されたセッションの情報は取得不可
        if (session.deleted) {
          throw new ChatSessionNotFoundError("Cannot get selectable pages from deleted session");
        }

        // コンテキスト管理ポートに選択可能ページ一覧取得リクエストを送信
        try {
          return await this.contextManagementPort.getSelectablePages(
            input.userId,
            input.sessionId,
            session.documentId,
          );
        } catch (error) {
          throw new AIModuleCommunicationError("Failed to get selectable pages", { cause: error });
        }
      });

      return selectablePages;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get selectable pages", { cause: error });
    }
  }

  async getChatSummary(sessionId: string): Promise<string> {
    try {
      // 入力値のバリデーション
      if (!sessionId) {
        throw new ChatValidationError("Session ID is required");
      }

      // コンテキスト管理ポートにチャット概要取得リクエストを送信
      try {
        return await this.contextManagementPort.getChatSummary(sessionId);
      } catch (error) {
        throw new AIModuleCommunicationError("Failed to get chat summary", { cause: error });
      }
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get chat summary", { cause: error });
    }
  }

  async prepareChatSession(sessionId: string): Promise<void> {
    try {
      // 入力値のバリデーション
      if (!sessionId) {
        throw new ChatValidationError("Session ID is required");
      }

      // コンテキスト管理ポートにチャット準備指示を送信
      try {
        await this.contextManagementPort.prepareChatSession(sessionId);
      } catch (error) {
        throw new AIModuleCommunicationError("Failed to prepare chat session", { cause: error });
      }
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to prepare chat session", { cause: error });
    }
  }

  async checkChatPreparationStatus(sessionId: string): Promise<boolean> {
    try {
      // 入力値のバリデーション
      if (!sessionId) {
        throw new ChatValidationError("Session ID is required");
      }

      // コンテキスト管理ポートにチャット準備状況確認リクエストを送信
      try {
        return await this.contextManagementPort.checkChatPreparationStatus(sessionId);
      } catch (error) {
        throw new AIModuleCommunicationError("Failed to check chat preparation status", { cause: error });
      }
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to check chat preparation status", { cause: error });
    }
  }
}
