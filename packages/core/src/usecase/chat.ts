import { createLogger, type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";

import {
  ChatMessageModel,
  type ChatMessageRepository,
  ChatSessionId,
  ChatSessionModel,
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  type ChatSessionRepository,
  CorrectionContext,
  MessageContent,
  MessageCorrectionError,
} from "../domain/chat/index.js";
import {
  DocumentId,
  DocumentNotFoundError,
  type DocumentRepository,
} from "../domain/document/index.js";
import { findOrCreateChatSession } from "../domain/services.js";
import { UserId, UserNotFoundError, type UserRepository } from "../domain/user/index.js";
import type { AIModulePort, DocumentForChat } from "./ports/ai-module.js";
import type { TextCorrectionPort } from "./ports/text-correction.js";
import { getValidChatRelatedData } from "./utils-ai-module.js";

const logger = createLogger("ChatUseCase");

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
 * 対話セッション一覧取得
 */
export const getChatSessions = async ({
  input,
  transactionManager,
  chatSessionRepository,
}: {
  input: GetChatSessionsInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
}): Promise<ChatSessionModel[]> => {
  try {
    const validatedInput = GetChatSessionsInputSchema.parse(input);
    const userIdObj = UserId.fromString(validatedInput.userId);
    const documentIdObj = DocumentId.fromString(validatedInput.documentId);

    return await transactionManager.executeInTx(async (tx) => {
      return await chatSessionRepository.findByUserIdAndDocumentId(tx, userIdObj, documentIdObj);
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get chat sessions", { cause: error });
  }
};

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
 * 対話セッション削除
 */
export const deleteChatSession = async ({
  input,
  transactionManager,
  chatSessionRepository,
  chatMessageRepository,
}: {
  input: DeleteChatSessionInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  chatMessageRepository: ChatMessageRepository;
}): Promise<void> => {
  try {
    const validatedInput = DeleteChatSessionInputSchema.parse(input);
    const sessionIdObj = ChatSessionId.fromString(validatedInput.sessionId);
    const requesterIdObj = UserId.fromString(validatedInput.requesterId);

    // 対話セッションの存在確認
    const session = await transactionManager.executeInTx(async (tx) => {
      return await chatSessionRepository.findById(tx, sessionIdObj);
    });
    if (!session) {
      throw new ChatSessionNotFoundError(`Chat session not found: ${validatedInput.sessionId}`);
    }

    // 権限チェック
    if (session.userId !== requesterIdObj) {
      throw new ChatSessionPermissionDeniedError(
        `Permission denied for chat session: ${validatedInput.sessionId}`,
      );
    }

    await transactionManager.executeInTx(async (tx) => {
      await chatMessageRepository.deleteBySessionId(tx, sessionIdObj);
      await chatSessionRepository.delete(tx, sessionIdObj);
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to delete chat session", { cause: error });
  }
};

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
 * 対話セッションステータス更新
 */
export const updateChatSessionStatus = async ({
  input,
  transactionManager,
  chatSessionRepository,
}: {
  input: UpdateChatSessionStatusInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
}): Promise<void> => {
  try {
    const validatedInput = UpdateChatSessionStatusInputSchema.parse(input);
    const sessionIdObj = ChatSessionId.fromString(validatedInput.sessionId);

    await transactionManager.executeInTx(async (tx) => {
      await chatSessionRepository.updateStatus(tx, sessionIdObj, validatedInput.status);
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to update chat session status", { cause: error });
  }
};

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
 * 対話セッション新規作成
 */
export const createChatSession = async ({
  input,
  transactionManager,
  chatSessionRepository,
  userRepository,
  documentRepository,
}: {
  input: CreateChatSessionInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
}): Promise<string> => {
  try {
    const userId = UserId.fromString(input.userId);
    const documentId = DocumentId.fromString(input.documentId);

    await transactionManager.executeInTx(async (tx) => {
      // ユーザーの存在確認
      const user = await userRepository.getUserById(tx, userId);
      if (!user) {
        throw new UserNotFoundError(`User not found: ${input.userId}`);
      }

      // ドキュメントの存在確認
      const document = await documentRepository.findById(tx, documentId);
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

    await transactionManager.executeInTx(async (tx) => {
      await chatSessionRepository.save(tx, chatSession);
    });
    return chatSession.id;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to create chat session", { cause: error });
  }
};

/**
 * 対話セッション取得または新規作成
 */
export const getOrCreateChatSession = async ({
  input,
  transactionManager,
  chatSessionRepository,
  userRepository,
  documentRepository,
}: {
  input: CreateChatSessionInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
}): Promise<string> => {
  try {
    const userId = UserId.fromString(input.userId);
    const documentId = DocumentId.fromString(input.documentId);
    const sessionId = await transactionManager.executeInTx((tx) => {
      return findOrCreateChatSession({
        tx,
        input: { userId, documentId },
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });
    return sessionId;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get or create chat session", { cause: error });
  }
};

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
 * ユーザーの有効セッション一覧取得
 */
export const getUserActiveSessions = async ({
  input,
  transactionManager,
  chatSessionRepository,
  userRepository,
}: {
  input: GetUserActiveSessionsInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
}): Promise<ChatSessionModel[]> => {
  try {
    const validatedInput = GetUserActiveSessionsInputSchema.parse(input);
    const userIdObj = UserId.fromString(validatedInput.userId);

    return await transactionManager.executeInTx(async (tx) => {
      // ユーザーの存在確認
      const user = await userRepository.getUserById(tx, userIdObj);
      if (!user) {
        throw new UserNotFoundError(`User not found: ${validatedInput.userId}`);
      }

      // 全ての対話セッション概要を取得
      const summaries = await chatSessionRepository.findSummariesByUserId(tx, userIdObj);

      // 各セッションの詳細情報を取得（statusを含む）
      const sessions: ChatSessionModel[] = [];
      for (const summary of summaries) {
        const sessionId = ChatSessionId.fromString(summary.id);
        const session = await chatSessionRepository.findById(tx, sessionId);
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
};

/**
 * テキスト補正用入力データのzodスキーマ
 */
export const CorrectChatMessageInputSchema = z.object({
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
export type CorrectChatMessageInput = z.infer<typeof CorrectChatMessageInputSchema>;

/**
 * テキスト補正
 */
export const correctChatMessage = async ({
  input,
  textCorrectionPort,
}: {
  input: CorrectChatMessageInput;
  textCorrectionPort: TextCorrectionPort;
}): Promise<string> => {
  try {
    const validatedInput = CorrectChatMessageInputSchema.parse(input);
    const messageContent = MessageContent.fromString(validatedInput.message);
    const correctionContext = CorrectionContext.fromObject(validatedInput.context);

    // メッセージ補正を実行
    let correctedMessage: string;
    try {
      correctedMessage = await textCorrectionPort.correctMessage(
        MessageContent.toString(messageContent),
        correctionContext,
      );
    } catch (error) {
      throw new MessageCorrectionError("Failed to correct message", { cause: error });
    }

    logger.info("Message corrected successfully", {
      context: {
        input: validatedInput,
        correctedMessage,
      },
    });

    return correctedMessage;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to correct message", { cause: error });
  }
};

/**
 * チャットページに表示するドキュメント取得用入力データのzodスキーマ
 */
export const GetDocumentForChatInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
});

/**
 * チャットページに表示するドキュメント取得用入力データ
 **/
export type GetDocumentForChatInput = z.input<typeof GetDocumentForChatInputSchema>;

/**
 * チャットページに表示するドキュメント取得
 */
export const getDocumentForChat = async ({
  input,
  transactionManager,
  aiModulePort,
  chatSessionRepository,
  userRepository,
  documentRepository,
}: {
  input: GetDocumentForChatInput;
  transactionManager: TransactionManager;
  aiModulePort: AIModulePort;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
}): Promise<DocumentForChat> => {
  try {
    const { session, userData, documentData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId: ChatSessionId.fromString(input.sessionId),
        userId: UserId.fromString(input.userId),
        documentRepository,
        chatSessionRepository,
        userRepository,
      });
    });

    const markdownContent = await aiModulePort.getPageContent(userData, session.id, documentData);
    return {
      title: documentData.title,
      markdownContent,
    };
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get page content", { cause: error });
  }
};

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
 * チャットメッセージ送信
 */
export const sendMessage = async ({
  input,
  transactionManager,
  chatSessionRepository,
  chatMessageRepository,
  userRepository,
  documentRepository,
  aiModulePort,
}: {
  input: SendMessageInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  chatMessageRepository: ChatMessageRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
  aiModulePort: AIModulePort;
}): Promise<{
  content: string;
  displayContent: string;
  chatFinished: boolean;
}> => {
  try {
    const validatedInput = SendMessageInputSchema.parse(input);
    const messageContent = MessageContent.fromString(validatedInput.humanMessage);

    const { session, userData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId: ChatSessionId.fromString(validatedInput.sessionId),
        userId: UserId.fromString(validatedInput.userId),
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    const aiResponseContent = await aiModulePort.sendMessage(
      userData,
      validatedInput.sessionId,
      validatedInput.humanMessage,
      validatedInput.isFirstMessage ?? false,
    );

    await transactionManager.executeInTx(async (tx) => {
      // 人間メッセージを保存（先に作成して保存）
      const humanMessage = ChatMessageModel.createHumanMessage({
        sessionId: session.id,
        userId: session.userId,
        content: MessageContent.toString(messageContent),
      });
      await chatMessageRepository.save(tx, humanMessage);

      // 少し待ってからAI応答メッセージを作成（時刻を確実に後にする）
      await new Promise((resolve) => setTimeout(resolve, 1));

      // AI応答メッセージを保存
      const aiMessage = ChatMessageModel.createAIMessage({
        sessionId: session.id,
        userId: session.userId,
        content: `${aiResponseContent.content}\n${aiResponseContent.displayContent}`,
      });
      await chatMessageRepository.save(tx, aiMessage);

      // 対話セッションの最終更新日時を更新
      const updatedSession = ChatSessionModel.updateLastUpdatedAt(session);
      await chatSessionRepository.save(tx, updatedSession);
    });
    return aiResponseContent;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to send message", { cause: error });
  }
};

/**
 * セッション別メッセージ取得用入力データのzodスキーマ
 */
export const GetMessagesBySessionIdInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
});

/**
 * セッション別メッセージ取得用入力データ
 */
export type GetMessagesBySessionIdInput = z.infer<typeof GetMessagesBySessionIdInputSchema>;

/**
 * セッション別メッセージ取得
 */
export const getMessagesBySessionId = async ({
  input,
  transactionManager,
  chatMessageRepository,
}: {
  input: GetMessagesBySessionIdInput;
  transactionManager: TransactionManager;
  chatMessageRepository: ChatMessageRepository;
}): Promise<ChatMessageModel[]> => {
  try {
    const validatedInput = GetMessagesBySessionIdInputSchema.parse(input);

    return await transactionManager.executeInTx(async (tx) => {
      return await chatMessageRepository.findBySessionId(
        tx,
        ChatSessionId.fromString(validatedInput.sessionId),
      );
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get messages by session ID", { cause: error });
  }
};

/**
 * チャット要約取得用入力データのzodスキーマ
 */
export const GetChatSummaryInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
});

/**
 * チャット要約取得用入力データ
 */
export type GetChatSummaryInput = z.infer<typeof GetChatSummaryInputSchema>;

/**
 * チャット要約取得
 */
export const getChatSummary = async ({
  input,
  transactionManager,
  chatSessionRepository,
  userRepository,
  documentRepository,
  aiModulePort,
}: {
  input: GetChatSummaryInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
  aiModulePort: AIModulePort;
}): Promise<string> => {
  try {
    const validatedInput = GetChatSummaryInputSchema.parse(input);

    const { session, userData, documentData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId: ChatSessionId.fromString(validatedInput.sessionId),
        userId: UserId.fromString(validatedInput.userId),
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    return await aiModulePort.getChatSummary(userData, session.id, documentData);
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get chat summary", { cause: error });
  }
};

/**
 * チャットセッション準備用入力データのzodスキーマ
 */
export const PrepareChatSessionInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
});

/**
 * チャットセッション準備用入力データ
 */
export type PrepareChatSessionInput = z.infer<typeof PrepareChatSessionInputSchema>;

/**
 * チャットセッション準備
 */
export const prepareChatSession = async ({
  input,
  transactionManager,
  chatSessionRepository,
  userRepository,
  documentRepository,
  aiModulePort,
}: {
  input: PrepareChatSessionInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
  aiModulePort: AIModulePort;
}): Promise<void> => {
  try {
    const validatedInput = PrepareChatSessionInputSchema.parse(input);

    const { session, userData, documentData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId: ChatSessionId.fromString(validatedInput.sessionId),
        userId: UserId.fromString(validatedInput.userId),
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    await aiModulePort.prepareChatSession(userData, session.id, documentData);
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to prepare chat session", { cause: error });
  }
};

/**
 * チャット準備状況確認用入力データのzodスキーマ
 */
export const CheckChatPreparationStatusInputSchema = z.object({
  sessionId: z.string().min(1, "Session ID is required"),
  userId: z.string().min(1, "User ID is required"),
});

/**
 * チャット準備状況確認用入力データ
 */
export type CheckChatPreparationStatusInput = z.infer<typeof CheckChatPreparationStatusInputSchema>;

/**
 * チャット準備状況確認
 */
export const checkChatPreparationStatus = async ({
  input,
  transactionManager,
  chatSessionRepository,
  userRepository,
  documentRepository,
  aiModulePort,
}: {
  input: CheckChatPreparationStatusInput;
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
  aiModulePort: AIModulePort;
}): Promise<boolean> => {
  try {
    const validatedInput = CheckChatPreparationStatusInputSchema.parse(input);

    const { session, userData, documentData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId: ChatSessionId.fromString(validatedInput.sessionId),
        userId: UserId.fromString(validatedInput.userId),
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    return await aiModulePort.checkChatPreparationStatus(userData, session.id, documentData);
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to check chat preparation status", { cause: error });
  }
};
