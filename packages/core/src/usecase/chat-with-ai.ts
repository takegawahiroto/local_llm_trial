import { createLogger, type TransactionManager, type Tx, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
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
} from "../domain/chat/index.js";
import { DocumentId, type DocumentRepository } from "../domain/document/index.js";
import type { UserId, UserRepository } from "../domain/user/index.js";

import type {
  AIModulePort,
  PageContentInfo,
  SelectablePageInfo,
  TextCorrectionPort,
} from "./ports/index.js";

const logger = createLogger("AIChatUseCase");

/**
 * テキスト補正用入力データのzodスキーマ
 */
export const CorrectTextInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
  message: z.string().min(1, "Message is required"),
  context: z.object({
    lastMessages: z.string().array(),
    documentContent: z.string(),
  }),
});

/**
 * テキスト補正用入力データ
 */
export type CorrectTextInput = z.infer<typeof CorrectTextInputSchema>;

/**
 * ページ選択用入力データのzodスキーマ
 */
export const SelectPageInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
  pageNumber: z.number().int().min(1, "Page number must be a positive integer"),
});

/**
 * ページ選択用入力データ
 */
export type SelectPageInput = z.infer<typeof SelectPageInputSchema>;

/**
 * チャットメッセージ送信用入力データのzodスキーマ
 */
export const SendMessageInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
  humanMessage: z.string().min(0),
  isFirstMessage: z.boolean().optional(),
});

/**
 * チャットメッセージ送信用入力データ
 */
export type SendMessageInput = z.infer<typeof SendMessageInputSchema>;

/**
 * 対話メッセージ管理ユースケース実装クラス
 */
export class ChatWithAIUseCase {
  private readonly transactionManager: TransactionManager;
  private readonly chatSessionRepository: ChatSessionRepository;
  private readonly chatMessageRepository: ChatMessageRepository;
  private readonly userRepository: UserRepository;
  private readonly documentRepository: DocumentRepository;
  private readonly aiChatPort: AIModulePort;
  private readonly textCorrectionPort: TextCorrectionPort;

  constructor(deps: {
    transactionManager: TransactionManager;
    chatSessionRepository: ChatSessionRepository;
    chatMessageRepository: ChatMessageRepository;
    userRepository: UserRepository;
    documentRepository: DocumentRepository;
    aiModulePort: AIModulePort;
    textCorrectionPort: TextCorrectionPort;
  }) {
    this.transactionManager = deps.transactionManager;
    this.chatSessionRepository = deps.chatSessionRepository;
    this.chatMessageRepository = deps.chatMessageRepository;
    this.userRepository = deps.userRepository;
    this.documentRepository = deps.documentRepository;
    this.aiChatPort = deps.aiModulePort;
    this.textCorrectionPort = deps.textCorrectionPort;
  }

  private async getUserData(tx: Tx, userId: UserId) {
    const userProfile = await this.userRepository.getUserById(tx, userId);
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
    const document = await this.documentRepository.findById(tx, DocumentId.fromString(documentId));
    if (!document) {
      throw new ChatValidationError(`Document not found: ${documentId}`);
    }
    if (document.analysisResult?.status !== "COMPLETED") {
      throw new ChatValidationError(`Document analysis is not completed: ${documentId}`);
    }
    return {
      title: document.title,
      documentId: document.id,
      outputJsonPath: document.analysisResult.outputJsonPath,
      imageBasePath: document.analysisResult.imageBasePath,
    };
  }

  private async getValidSession(
    tx: Tx,
    args: {
      sessionId: string;
      userId: string;
    },
  ): Promise<ChatSessionModel> {
    const session = await this.chatSessionRepository.findById(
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

  async sendMessage(input: SendMessageInput): Promise<{
    content: string;
    displayContent: string;
    chatFinished: boolean;
  }> {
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
        // 人間メッセージを保存（先に作成して保存）
        const humanMessage = ChatMessageModel.createHumanMessage({
          sessionId: session.id,
          userId: session.userId,
          content: MessageContent.toString(messageContent),
        });
        await this.chatMessageRepository.save(tx, humanMessage);

        // 少し待ってからAI応答メッセージを作成（時刻を確実に後にする）
        await new Promise((resolve) => setTimeout(resolve, 1));

        // AI応答メッセージを保存
        const aiMessage = ChatMessageModel.createAIMessage({
          sessionId: session.id,
          userId: session.userId,
          content: `${aiResponseContent.content}\n${aiResponseContent.displayContent}`,
        });
        await this.chatMessageRepository.save(tx, aiMessage);

        // 対話セッションの最終更新日時を更新
        const updatedSession = ChatSessionModel.updateLastUpdatedAt(session);
        await this.chatSessionRepository.save(tx, updatedSession);
      });
      return aiResponseContent;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to send message", { cause: error });
    }
  }

  async correctText(input: CorrectTextInput): Promise<string> {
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
        return await this.chatMessageRepository.findBySessionId(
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

      const markdownContent = await this.aiChatPort.getPageContent(
        userData,
        session.id,
        documentData,
      );
      return {
        title: documentData.title,
        markdownContent,
      };
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get page content", { cause: error });
    }
  }

  async getChatSummary(input: { sessionId: string; userId: string }): Promise<string> {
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

  async checkDialoguePlannerChatReady(input: {
    sessionId: string;
    userId: string;
  }): Promise<boolean> {
    try {
      // dialogue_plannerのis_chat_ready()を直接呼び出すための新しいエンドポイントを使用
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

      return await this.aiChatPort.checkDialoguePlannerChatReady(
        userData,
        session.id,
        documentData,
      );
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to check dialogue planner chat ready status", { cause: error });
    }
  }

  async selectPage(input: SelectPageInput): Promise<void> {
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
  }): Promise<{ title: string; pages: SelectablePageInfo[] }> {
    try {
      const { documentData } = await this.transactionManager.executeInTx(async (tx) => {
        const session = await this.getValidSession(tx, input);
        const documentData = await this.getDocumentData(tx, session.documentId, session.userId);
        return {
          documentData,
        };
      });
      const pages = await this.aiChatPort.getSelectablePages(input.sessionId, documentData);
      return {
        title: documentData.title,
        pages: pages,
      };
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get selectable pages", { cause: error });
    }
  }
}
