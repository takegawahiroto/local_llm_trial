import { createLogger, type TransactionManager, type Tx, throwIfCustomError } from "@shared";
import {
  ChatMessageModel,
  type ChatMessageRepository,
  ChatSessionId,
  ChatSessionModel,
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  type ChatSessionRepository,
  ChatValidationError,
  CorrectionContext,
  MessageContent,
  MessageCorrectionError,
  PageNumber,
} from "@/domain/chat";
import { DocumentId, type DocumentRepository } from "@/domain/document";
import type { UserId, UserRepository } from "@/domain/user";

import type {
  AIModulePort,
  PageContentInfo,
  SelectablePageInfo,
  TextCorrectionPort,
} from "./ports";

const logger = createLogger("AIChatUseCase");

/**
 * 対話メッセージ管理ユースケースインターフェース
 */
export interface ChatWithAIUseCase {
  /**
   * 人間メッセージ送信/AI応答受信
   */
  sendMessage: (input: {
    sessionId: string;
    userId: string;
    humanMessage: string;
  }) => Promise<string>;

  /**
   * 人間メッセージの補正
   */
  correctText: (input: {
    userId: string;
    message: string;
    context: {
      lastMessages: string[];
      documentContent: string;
    };
  }) => Promise<string>;

  /**
   * セッションのメッセージ一覧取得
   */
  getMessagesBySessionId: (input: {
    sessionId: string;
    userId: string;
  }) => Promise<ChatMessageModel[]>;

  /**
   * 対話セッション対象ページ取得
   */
  getPageContent: (input: { sessionId: string; userId: string }) => Promise<PageContentInfo>;

  /**
   * チャット概要取得
   */
  getChatSummary: (input: { sessionId: string; userId: string }) => Promise<string>;

  /**
   * チャット準備指示
   */
  prepareChatSession: (input: { sessionId: string; userId: string }) => Promise<void>;

  /**
   * チャット準備状況確認
   */
  checkChatPreparationStatus: (input: { sessionId: string; userId: string }) => Promise<boolean>;

  /**
   * 対話セッション対象ページ選択
   */
  selectPage: (input: { sessionId: string; userId: string; pageNumber: number }) => Promise<void>;

  /**
   * 対話セッション対象選択可能ページ一覧取得
   */
  getSelectablePages: (input: {
    sessionId: string;
    userId: string;
  }) => Promise<SelectablePageInfo[]>;
}

/**
 * 対話メッセージ管理ユースケース実装クラス
 */
export class ChatWithAICaseImpl implements ChatWithAIUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,

    private readonly chatSessionRepo: ChatSessionRepository,
    private readonly chatMessageRepo: ChatMessageRepository,
    private readonly userRepo: UserRepository,
    private readonly documentRepo: DocumentRepository,

    private readonly aiChatPort: AIModulePort,
    private readonly textCorrectionPort: TextCorrectionPort,
  ) {}

  private async getUserData(tx: Tx, userId: UserId) {
    const userProfile = await this.userRepo.getUserById(tx, userId);
    if (!userProfile) {
      throw new ChatValidationError(`User not found: ${userId}`);
    }

    if (userProfile.name === undefined || userProfile.department === undefined) {
      throw new ChatValidationError("User profile is incomplete");
    }
    return {
      userId: userProfile.id,
      userName: userProfile.name,
      userDepartment: userProfile.department,
    };
  }

  private async getDocumentData(tx: Tx, documentId: DocumentId, _userId: UserId) {
    const document = await this.documentRepo.findById(tx, DocumentId.fromString(documentId));
    if (!document) {
      throw new ChatValidationError(`Document not found: ${documentId}`);
    }
    if (document.analysisResult?.status !== "COMPLETED") {
      throw new ChatValidationError("Document analysis is not completed");
    }
    return {
      documentId: document.id,
      outputPath: document.analysisResult.outputPath,
    };
  }

  private async getValidSession(
    tx: Tx,
    args: {
      sessionId: string;
      userId: string;
    },
  ): Promise<ChatSessionModel> {
    const session = await this.chatSessionRepo.findById(
      tx,
      ChatSessionId.fromString(args.sessionId),
    );
    if (!session) {
      throw new ChatSessionNotFoundError(`Chat session not found: ${args.sessionId}`);
    }
    if (session.userId !== args.userId) {
      throw new ChatSessionPermissionDeniedError(
        `Permission denied for chat session: ${args.sessionId}`,
      );
    }
    if (session.deleted) {
      throw new ChatSessionNotFoundError("Cannot access deleted chat session");
    }
    return session;
  }

  async sendMessage(input: {
    sessionId: string;
    userId: string;
    humanMessage: string;
    isFirstMessage?: boolean; // 初回メッセージかどうか
  }): Promise<string> {
    try {
      const messageContent = MessageContent.fromString(input.humanMessage);

      const { session, userData } = await this.transactionManager.executeInTx(async (tx) => {
        const session = await this.getValidSession(tx, {
          sessionId: input.sessionId,
          userId: input.userId,
        });
        const userData = await this.getUserData(tx, session.userId);
        // ドキュメントの分析状況も確認
        await this.getDocumentData(tx, session.documentId, session.userId);
        return {
          session,
          userData,
        };
      });

      const aiResponseContent = await this.aiChatPort.sendMessage(
        userData,
        input.sessionId,
        input.humanMessage,
        input.isFirstMessage ?? false,
      );

      await this.transactionManager.executeInTx(async (tx) => {
        // 人間メッセージを保存
        const humanMessage = ChatMessageModel.createHumanMessage({
          sessionId: session.id,
          userId: session.userId,
          content: MessageContent.toString(messageContent),
        });
        await this.chatMessageRepo.save(tx, humanMessage);

        // AI応答メッセージを保存
        const aiMessage = ChatMessageModel.createAIMessage({
          sessionId: session.id,
          userId: session.userId,
          content: aiResponseContent,
        });
        await this.chatMessageRepo.save(tx, aiMessage);

        // 対話セッションの最終更新日時を更新
        const updatedSession = ChatSessionModel.updateLastUpdatedAt(session);
        await this.chatSessionRepo.save(tx, updatedSession);
      });
      const aiResponse = aiResponseContent;
      return aiResponse;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to send message", { cause: error });
    }
  }

  async correctText(input: {
    userId: string;
    message: string;
    context: {
      lastMessages: string[];
      documentContent: string;
    };
  }): Promise<string> {
    try {
      const messageContent = MessageContent.fromString(input.message);
      const correctionContext = CorrectionContext.fromObject(input.context);

      // メッセージ補正を実行
      let correctedMessage: string;
      try {
        correctedMessage = await this.textCorrectionPort.correctMessage(
          MessageContent.toString(messageContent),
          correctionContext,
        );
      } catch (error) {
        throw new MessageCorrectionError("Failed to correct message", { cause: error });
      }

      logger.info("Message corrected successfully", {
        context: {
          input,
          correctedMessage,
        },
      });

      return correctedMessage;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to correct message", { cause: error });
    }
  }

  async getMessagesBySessionId(input: {
    sessionId: string;
    userId: string;
  }): Promise<ChatMessageModel[]> {
    try {
      const messages = await this.transactionManager.executeInTx(async (tx) => {
        return await this.chatMessageRepo.findBySessionId(
          tx,
          ChatSessionId.fromString(input.sessionId),
        );
      });
      return messages;
    } catch (error) {
      throw new Error("Failed to get messages by session ID", { cause: error });
    }
  }

  async getPageContent(input: { sessionId: string; userId: string }): Promise<PageContentInfo> {
    try {
      const { session, userData, documentData } = await this.transactionManager.executeInTx(
        async (tx) => {
          const session = await this.getValidSession(tx, input);
          const userData = await this.getUserData(tx, session.userId);
          const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
          return {
            session,
            userData,
            documentData,
          };
        },
      );

      return await this.aiChatPort.getPageContent(userData, session.id, documentData);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get page content", { cause: error });
    }
  }

  async getChatSummary(input: { sessionId: string; userId: string }): Promise<string> {
    try {
      // コンテキスト管理ポートにチャット概要取得リクエストを送信
      const { session, userData, documentData } = await this.transactionManager.executeInTx(
        async (tx) => {
          const session = await this.getValidSession(tx, input);
          const userData = await this.getUserData(tx, session.userId);
          const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
          return {
            session,
            userData,
            documentData,
          };
        },
      );

      return await this.aiChatPort.getChatSummary(userData, session.id, documentData);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get chat summary", { cause: error });
    }
  }

  async prepareChatSession(input: { sessionId: string; userId: string }): Promise<void> {
    try {
      // コンテキスト管理ポートにチャット準備指示を送信
      const { session, userData, documentData } = await this.transactionManager.executeInTx(
        async (tx) => {
          const session = await this.getValidSession(tx, input);
          const userData = await this.getUserData(tx, session.userId);
          const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
          return {
            session,
            userData,
            documentData,
          };
        },
      );
      await this.aiChatPort.prepareChatSession(userData, session.id, documentData);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to prepare chat session", { cause: error });
    }
  }

  async checkChatPreparationStatus(input: { sessionId: string; userId: string }): Promise<boolean> {
    try {
      // コンテキスト管理ポートにチャット準備状況確認リクエストを送信
      const { session, userData, documentData } = await this.transactionManager.executeInTx(
        async (tx) => {
          const session = await this.getValidSession(tx, input);
          const userData = await this.getUserData(tx, session.userId);
          const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
          return {
            session,
            userData,
            documentData,
          };
        },
      );

      return await this.aiChatPort.checkChatPreparationStatus(userData, session.id, documentData);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to check chat preparation status", { cause: error });
    }
  }

  async selectPage(input: {
    sessionId: string;
    userId: string;
    pageNumber: number;
  }): Promise<void> {
    try {
      const pageNumber = PageNumber.fromNumber(input.pageNumber);
      const { session, userData, documentData } = await this.transactionManager.executeInTx(
        async (tx) => {
          const session = await this.getValidSession(tx, input);
          const userData = await this.getUserData(tx, session.userId);
          const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
          return {
            session,
            userData,
            documentData,
          };
        },
      );

      await this.aiChatPort.selectPage(
        session.id,
        userData,
        documentData,
        PageNumber.toNumber(pageNumber),
      );
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to select page", { cause: error });
    }
  }

  async getSelectablePages(input: {
    sessionId: string;
    userId: string;
  }): Promise<SelectablePageInfo[]> {
    try {
      const { documentData } = await this.transactionManager.executeInTx(async (tx) => {
        const session = await this.getValidSession(tx, input);
        const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
        return {
          documentData,
        };
      });
      return await this.aiChatPort.getSelectablePages(input.sessionId, documentData);
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get selectable pages", { cause: error });
    }
  }
}
