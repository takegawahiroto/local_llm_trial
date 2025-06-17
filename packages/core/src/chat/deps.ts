import { type DIContainer, defineDependency, defineProvider } from "@core/shared";
import { drizzlePgTransactionManager } from "@core/shared/transaction/drizzle-pg";

import { DrizzleChatSessionRepository } from "./infra/drizzle-pg/session-repository";
import { DrizzleChatMessageRepository } from "./infra/drizzle-pg/message-repository";

import { type ChatMessageUseCase, ChatMessageUseCaseImpl } from "./usecase/message";
import { type ChatSessionUseCase, ChatSessionUseCaseImpl } from "./usecase/session";
import { type ChatContextUseCase, ChatContextUseCaseImpl } from "./usecase/context";
import type {
  ConversationPort,
  ContextManagementPort,
  MessageCorrectionPort,
} from "./usecase/ports";
import { documentManagementUseCaseProvider } from "@core/document";
import { userUseCaseProvider } from "@core/user";

// 内部トークン
const chatMessageUseCaseToken = defineDependency<ChatMessageUseCase>("Chat.MessageUseCase");
const chatSessionUseCaseToken = defineDependency<ChatSessionUseCase>("Chat.SessionUseCase");
const chatContextUseCaseToken = defineDependency<ChatContextUseCase>("Chat.ContextUseCase");

// 外部依存関係トークン
const conversationPort = defineDependency<ConversationPort>("Chat.ConversationPort");
const contextManagementPort = defineDependency<ContextManagementPort>("Chat.ContextManagementPort");
const messageCorrectionPort = defineDependency<MessageCorrectionPort>("Chat.MessageCorrectionPort");

/**
 * 対話メッセージ管理ユースケースの実装定義
 */
export const chatMessageUseCaseProvider = {
  /** ユースケースの依存関係トークン */
  token: chatMessageUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるChatMessageUseCase
   */
  drizzlePg: defineProvider(chatMessageUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
      conversationPort,
      messageCorrectionPort,
    },
    factory: ({ drizzlePgTransactionManager, conversationPort, messageCorrectionPort }) => {
      const sessionRepo = new DrizzleChatSessionRepository(drizzlePgTransactionManager);
      const messageRepo = new DrizzleChatMessageRepository(drizzlePgTransactionManager);

      return new ChatMessageUseCaseImpl(
        sessionRepo,
        messageRepo,
        conversationPort,
        messageCorrectionPort,
      );
    },
  }),
};

/**
 * 対話セッション管理ユースケースの実装定義
 */
export const chatSessionUseCaseProvider = {
  /** ユースケースの依存関係トークン */
  token: chatSessionUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるChatSessionUseCase
   */
  drizzlePg: defineProvider(chatSessionUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
      documentManagementUseCase: documentManagementUseCaseProvider.token,
      userUseCase: userUseCaseProvider.token,
    },
    factory: ({ drizzlePgTransactionManager, documentManagementUseCase, userUseCase }) => {
      const sessionRepo = new DrizzleChatSessionRepository(drizzlePgTransactionManager);
      const messageRepo = new DrizzleChatMessageRepository(drizzlePgTransactionManager);

      return new ChatSessionUseCaseImpl(
        sessionRepo,
        messageRepo,
        userUseCase,
        documentManagementUseCase,
      );
    },
  }),
};

/**
 * 対話コンテキスト管理ユースケースの実装定義
 */
export const chatContextUseCaseProvider = {
  /** ユースケースの依存関係トークン */
  token: chatContextUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるChatContextUseCase
   */
  drizzlePg: defineProvider(chatContextUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
      contextManagementPort,
    },
    factory: ({ drizzlePgTransactionManager, contextManagementPort }) => {
      const sessionRepo = new DrizzleChatSessionRepository(drizzlePgTransactionManager);

      return new ChatContextUseCaseImpl(
        sessionRepo,
        contextManagementPort,
      );
    },
  }),
};

/**
 * 対話メッセージ管理ユースケースの登録
 */
export const registerChatMessageUseCase = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
    conversationPort: ConversationPort;
    messageCorrectionPort: MessageCorrectionPort;
  },
) => {
  container.registerValue(conversationPort, args.conversationPort);
  container.registerValue(messageCorrectionPort, args.messageCorrectionPort);
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(chatMessageUseCaseProvider.drizzlePg);
      break;
    default:
      throw new Error(`Unsupported ChatMessageUseCase implementation: ${args.db.type}`);
  }
};

/**
 * 対話セッション管理ユースケースの登録
 */
export const registerChatSessionUseCase = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
  },
) => {
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(chatSessionUseCaseProvider.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported ChatSessionUseCase implementation: ${args.db.type}`);
  }
};

/**
 * 対話コンテキスト管理ユースケースの登録
 */
export const registerChatContextUseCase = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
    contextManagementPort: ContextManagementPort;
  },
) => {
  container.registerValue(contextManagementPort, args.contextManagementPort);
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(chatContextUseCaseProvider.drizzlePg);
      break;
    default:
      throw new Error(`Unsupported ChatContextUseCase implementation: ${args.db.type}`);
  }
};

/**
 * チャットコンテキストの登録
 */
export const registerChatContext = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
    conversationPort: ConversationPort;
    messageCorrectionPort: MessageCorrectionPort;
    contextManagementPort: ContextManagementPort;
  },
) => {
  registerChatMessageUseCase(container, args);
  registerChatSessionUseCase(container, args);
  registerChatContextUseCase(container, args);
};
