import {
  type DIContainer,
  defineDependency,
  defineProvider,
  transactionManagerToken,
} from "@shared";
import { repositories } from "@/domain/deps";

import { type ChatSessionUseCase, ChatSessionUseCaseImpl } from "./chat-session-manage";
import { ChatWithAICaseImpl, type ChatWithAIUseCase } from "./chat-with-ai";
import { type DocumentManagementUseCase, DocumentManagementUseCaseImpl } from "./document-manage";
import { type DocumentUploadUseCase, DocumentUploadUseCaseImpl } from "./document-upload";
import type {
  AIModulePort,
  DocumentAnalysisQueue,
  DocumentMetadataExtractor,
  DocumentStorage,
  TextCorrectionPort,
} from "./ports";
import { type UserProfileUseCase, UserProfileUseCaseImpl } from "./user-profile-manage";

export const useCases = {
  UserProfile: defineDependency<UserProfileUseCase>("UserProfileUseCase"),
  DocumentManagementUseCase: defineDependency<DocumentManagementUseCase>(
    "DocumentManagementUseCase",
  ),
  DocumentUploadUseCase: defineDependency<DocumentUploadUseCase>("DocumentUploadUseCase"),
  ChatWithAiUseCase: defineDependency<ChatWithAIUseCase>("ChatWithAiUseCase"),
  ChatSessionManagementUseCase: defineDependency<ChatSessionUseCase>(
    "ChatSessionManagementUseCase",
  ),
};

export const registerUserProfileUseCase = (container: DIContainer) => {
  container.registerProvider(
    defineProvider(useCases.UserProfile, {
      dependencies: {
        transactionManager: transactionManagerToken,
        userRepository: repositories.UserRepository,
      },
      factory: (deps) => new UserProfileUseCaseImpl(deps.transactionManager, deps.userRepository),
    }),
  );
};

export const registerDocumentManagementUseCase = (container: DIContainer) => {
  container.registerProvider(
    defineProvider(useCases.DocumentManagementUseCase, {
      dependencies: {
        transactionManager: transactionManagerToken,
        documentRepository: repositories.DocumentRepository,
      },
      factory: (deps) =>
        new DocumentManagementUseCaseImpl(deps.transactionManager, deps.documentRepository),
    }),
  );
};

export const registerDocumentUploadUseCase = (
  container: DIContainer,
  config: {
    metdataExtractor: DocumentMetadataExtractor;
    documentAnalysisQueue: DocumentAnalysisQueue;
    documentStorage: DocumentStorage;
  },
) => {
  container.registerProvider(
    defineProvider(useCases.DocumentUploadUseCase, {
      dependencies: {
        transactionManager: transactionManagerToken,
        documentRepository: repositories.DocumentRepository,
      },
      factory: (deps) =>
        new DocumentUploadUseCaseImpl(
          deps.transactionManager,
          deps.documentRepository,
          config.metdataExtractor,
          config.documentStorage,
          config.documentAnalysisQueue,
        ),
    }),
  );
};

export const registerChatWithAiUseCase = (
  container: DIContainer,
  config: {
    aiModulePort: AIModulePort;
    textCorrectionPort: TextCorrectionPort;
  },
) => {
  container.registerProvider(
    defineProvider(useCases.ChatWithAiUseCase, {
      dependencies: {
        transactionManager: transactionManagerToken,
        chatSessionRepository: repositories.ChatSessionRepository,
        chatMessageRepository: repositories.ChatMessageRepository,
        userRepository: repositories.UserRepository,
        documentRepository: repositories.DocumentRepository,
      },
      factory: (deps) =>
        new ChatWithAICaseImpl(
          deps.transactionManager,
          deps.chatSessionRepository,
          deps.chatMessageRepository,
          deps.userRepository,
          deps.documentRepository,
          config.aiModulePort,
          config.textCorrectionPort,
        ),
    }),
  );
};

export const registerChatSessionManagementUseCase = (container: DIContainer) => {
  container.registerProvider(
    defineProvider(useCases.ChatSessionManagementUseCase, {
      dependencies: {
        transactionManager: transactionManagerToken,
        chatSessionRepository: repositories.ChatSessionRepository,
        chatMessageRepository: repositories.ChatMessageRepository,
        userRepository: repositories.UserRepository,
        documentRepository: repositories.DocumentRepository,
      },
      factory: (deps) =>
        new ChatSessionUseCaseImpl(
          deps.transactionManager,
          deps.chatSessionRepository,
          deps.chatMessageRepository,
          deps.documentRepository,
          deps.userRepository,
        ),
    }),
  );
};
