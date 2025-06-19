import { type DIContainer, defineProvider } from "@shared";
import { repositories } from "@/domain/deps";

import { DrizzleChatMessageRepository } from "./chat-message-repository";
import { DrizzleChatSessionRepository } from "./chat-session-repository";
import { DrizzleDocumentRepository } from "./document-repository";
import { drizzlePgTransactionManagerProvider } from "./transaction";
import { DrizzleUserRepository } from "./user-repository";

export {
  drizzlePgTransactionManagerProvider,
  registerDrizzlePgTransactionManager,
} from "./transaction";

type RepoProviders = {
  [K in keyof typeof repositories]: { token: (typeof repositories)[K]; provider: unknown };
};

export const repositoryProviders = {
  UserRepository: defineProvider(repositories.UserRepository, {
    dependencies: {
      txAdapter: drizzlePgTransactionManagerProvider.token,
    },
    factory: ({ txAdapter }) => new DrizzleUserRepository(txAdapter),
  }),
  DocumentRepository: defineProvider(repositories.DocumentRepository, {
    dependencies: {
      txAdapter: drizzlePgTransactionManagerProvider.token,
    },
    factory: ({ txAdapter }) => new DrizzleDocumentRepository(txAdapter),
  }),
  ChatSessionRepository: defineProvider(repositories.ChatSessionRepository, {
    dependencies: {
      txAdapter: drizzlePgTransactionManagerProvider.token,
    },
    factory: ({ txAdapter }) => new DrizzleChatSessionRepository(txAdapter),
  }),
  ChatMessageRepository: defineProvider(repositories.ChatMessageRepository, {
    dependencies: {
      txAdapter: drizzlePgTransactionManagerProvider.token,
    },
    factory: ({ txAdapter }) => new DrizzleChatMessageRepository(txAdapter),
  }),
} satisfies RepoProviders;

export const registerDrizzlePgRepositories = (container: DIContainer) => {
  container.registerProvider(repositoryProviders.UserRepository);
  container.registerProvider(repositoryProviders.DocumentRepository);
  container.registerProvider(repositoryProviders.ChatSessionRepository);
  container.registerProvider(repositoryProviders.ChatMessageRepository);
};
