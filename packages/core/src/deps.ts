import {
  type BasicAuthUseCase,
  deps as basicAuthDeps,
  providers as basicAuthProviders,
} from "@repo/basic-auth";
import {
  AsyncLocalStorageTransactionManager,
  type DependencyToken,
  type DIContainer,
  defineDependency,
  defineProvider,
  type TransactionAdapter,
  type TransactionManager,
} from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";

import type { ChatMessageRepository, ChatSessionRepository } from "./domain/chat/repository.js";
import type { DocumentRepository } from "./domain/document/repository.js";
import type { UserRepository } from "./domain/user/repository.js";
// import type { DrizzlePgDatabase, DrizzlePgTransaction } from "./infra/db-drizzle-pg/transaction";
import { APIAIModulePort } from "./infra/ports/ai-module/api-ai-module.js";
import { MockAIChatModule as MockAIModule } from "./infra/ports/ai-module/mock-ai-module.js";
import { AwsBatchDocumentAnalysisQueue } from "./infra/ports/document-analyzer/aws-batch-document-analyzer.js";
import { MockDocumentAnalysisQueue } from "./infra/ports/document-analyzer/mock-document-analyzer.js";
import { PdfjsMetadataExtractorProcessorImpl } from "./infra/ports/document-metadata/pdfjs-document-metadata.js";
import { LocalDocumentStorage } from "./infra/ports/document-storage/local-document-storage.js";
import { S3DocumentStorage } from "./infra/ports/document-storage/s3-document-storage.js";
import { AzureOpenAIMessageCorrection } from "./infra/ports/text-correction/azure-openai-text-correction.js";
import { MockTextCorrectionPort } from "./infra/ports/text-correction/mock-text-correction.js";
import {
  ChatSessionUseCase,
  ChatWithAIUseCase,
  DocumentManagementUseCase,
  DocumentUploadUseCase,
  UserProfileUseCase,
} from "./usecase/index.js";
import type {
  AIModulePort,
  DocumentAnalysisQueue,
  DocumentMetadataExtractor,
  DocumentStorage,
  TextCorrectionPort,
} from "./usecase/ports/index.js";

export const deps = {
  // common
  TransactionManager: defineDependency<TransactionManager>("TransactionManager"),
  // DrizzlePgTransactionAdapter: defineDependency<TransactionAdapter<DrizzlePgTransaction>>(
  //   "DrizzlePgTransactionAdapter",
  // ),
  // DrizzlePgDatabase: defineDependency<DrizzlePgDatabase>("DrizzlePgDatabase"),
  DynamoDBTransactionAdapter: defineDependency<TransactionAdapter<DynamoDBTransaction>>(
    "DynamoDBTransactionAdapter",
  ),

  // repositories
  ChatSessionRepository: defineDependency<ChatSessionRepository>("ChatSessionRepository"),
  ChatMessageRepository: defineDependency<ChatMessageRepository>("ChatMessageRepository"),
  DocumentRepository: defineDependency<DocumentRepository>("DocumentRepository"),
  UserRepository: defineDependency<UserRepository>("UserRepository"),
  BasicAuthInfoRepository: basicAuthDeps.BasicAuthInfoRepository,

  // ports
  AIModulePort: defineDependency<AIModulePort>("AIModulePort"),
  DocumentAnalysisQueue: defineDependency<DocumentAnalysisQueue>("DocumentAnalysisQueue"),
  DocumentMetadataExtractor: defineDependency<DocumentMetadataExtractor>(
    "DocumentMetadataExtractor",
  ),
  DocumentStorage: defineDependency<DocumentStorage>("DocumentStorage"),
  TextCorrectionPort: defineDependency<TextCorrectionPort>("TextCorrectionPort"),

  // usecases
  UserProfileUseCase: defineDependency<UserProfileUseCase>("UserProfileUseCase"),
  DocumentManagementUseCase: defineDependency<DocumentManagementUseCase>(
    "DocumentManagementUseCase",
  ),
  DocumentUploadUseCase: defineDependency<DocumentUploadUseCase>("DocumentUploadUseCase"),
  ChatSessionUseCase: defineDependency<ChatSessionUseCase>("ChatSessionUseCase"),
  ChatWithAIUseCase: defineDependency<ChatWithAIUseCase>("ChatWithAIUseCase"),
  BasicAuthUseCase: basicAuthDeps.BasicAuthUseCase,
};

const definePortProvider = <
  Tk extends DependencyToken<unknown>,
  T extends new (
    // biome-ignore lint/suspicious/noExplicitAny: 型推論に必要
    ...args: any
    // biome-ignore lint/suspicious/noExplicitAny: 型推論に必要
  ) => any,
>(
  token: Tk,
  port: T,
) => {
  return (container: DIContainer, ...params: ConstructorParameters<T>) =>
    container.registerProvider(
      defineProvider(token, {
        dependencies: {},
        factory: () => new port(...params),
      }),
    );
};

export const providers = {
  transaction: {
    // drizzlePg: (db: DrizzlePgDatabase, container: DIContainer) => {
    //   const manager = new AsyncLocalStorageTransactionManager<DrizzlePgTransaction>(db);
    //   container.registerValue(deps.DrizzlePgDatabase, db);
    //   container.registerValue(deps.TransactionManager, manager);
    //   container.registerValue(deps.DrizzlePgTransactionAdapter, manager);
    // },
    dynamodb: async (
      client: import("@aws-sdk/lib-dynamodb").DynamoDBDocumentClient,
      container: DIContainer,
    ) => {
      const marker = Symbol("DynamoDBTransactionManager");
      const ddbTransaction = import("@repo/shared/transaction/dynamodb");
      container.registerProvider(
        defineProvider(deps.TransactionManager, {
          dependencies: {},
          factory: async () => {
            const { TransactionalDynamoDB } = await ddbTransaction;
            return new AsyncLocalStorageTransactionManager<DynamoDBTransaction>(
              new TransactionalDynamoDB(client),
              marker,
            );
          },
        }),
      );
      container.registerProvider(
        defineProvider(deps.DynamoDBTransactionAdapter, {
          dependencies: { txManager: deps.TransactionManager },
          factory: async ({ txManager }) => {
            if (!(txManager instanceof AsyncLocalStorageTransactionManager)) {
              throw new Error("TransactionManager must be AsyncLocalStorageTransactionManager");
            }
            if (txManager.marker !== marker) {
              throw new Error("TransactionManager is not for dynamodb");
            }
            return txManager as AsyncLocalStorageTransactionManager<DynamoDBTransaction>;
          },
        }),
      );
    },
  },
  repositories: {
    // drizzlePg: (container: DIContainer) => {
    //   const drizzlePg = import("./infra/db-drizzle-pg");
    //   container.registerProvider(
    //     defineProvider(deps.ChatSessionRepository, {
    //       dependencies: {
    //         txAdapter: deps.DrizzlePgTransactionAdapter,
    //       },
    //       factory: async ({ txAdapter }) =>
    //         new (await drizzlePg).DrizzleChatSessionRepository(txAdapter),
    //     }),
    //   );
    //   container.registerProvider(
    //     defineProvider(deps.ChatMessageRepository, {
    //       dependencies: {
    //         txAdapter: deps.DrizzlePgTransactionAdapter,
    //       },
    //       factory: async ({ txAdapter }) =>
    //         new (await drizzlePg).DrizzleChatMessageRepository(txAdapter),
    //     }),
    //   );
    //   container.registerProvider(
    //     defineProvider(deps.DocumentRepository, {
    //       dependencies: {
    //         txAdapter: deps.DrizzlePgTransactionAdapter,
    //       },
    //       factory: async ({ txAdapter }) =>
    //         new (await drizzlePg).DrizzleDocumentRepository(txAdapter),
    //     }),
    //   );
    //   container.registerProvider(
    //     defineProvider(deps.UserRepository, {
    //       dependencies: {
    //         txAdapter: deps.DrizzlePgTransactionAdapter,
    //       },
    //       factory: async ({ txAdapter }) => new (await drizzlePg).DrizzleUserRepository(txAdapter),
    //     }),
    //   );
    //   container.registerProvider(
    //     basicAuthProviders.BasicAuthInfoRepository.drizzlePg(deps.DrizzlePgTransactionAdapter),
    //   );
    // },
    dynamodb: (
      container: DIContainer,
      tableNames: {
        chatSession: string;
        chatMessage: string;
        document: string;
        user: string;
        basicAuthInfo: string;
      },
    ) => {
      const dynamodb = import("./infra/db-dynamodb/index.js");
      container.registerProvider(
        defineProvider(deps.ChatSessionRepository, {
          dependencies: {
            txAdapter: deps.DynamoDBTransactionAdapter,
          },
          factory: async ({ txAdapter }) =>
            new (await dynamodb).DynamoDBChatSessionRepository(txAdapter, tableNames.chatSession),
        }),
      );
      container.registerProvider(
        defineProvider(deps.ChatMessageRepository, {
          dependencies: {
            txAdapter: deps.DynamoDBTransactionAdapter,
          },
          factory: async ({ txAdapter }) =>
            new (await dynamodb).DynamoDBChatMessageRepository(txAdapter, tableNames.chatMessage),
        }),
      );
      container.registerProvider(
        defineProvider(deps.DocumentRepository, {
          dependencies: {
            txAdapter: deps.DynamoDBTransactionAdapter,
          },
          factory: async ({ txAdapter }) =>
            new (await dynamodb).DynamoDBDocumentRepository(txAdapter, tableNames.document),
        }),
      );
      container.registerProvider(
        defineProvider(deps.UserRepository, {
          dependencies: {
            txAdapter: deps.DynamoDBTransactionAdapter,
          },
          factory: async ({ txAdapter }) =>
            new (await dynamodb).DynamoDBUserRepository(txAdapter, tableNames.user),
        }),
      );
      container.registerProvider(
        basicAuthProviders.BasicAuthInfoRepository.dynamoDB(
          deps.DynamoDBTransactionAdapter,
          tableNames.basicAuthInfo,
        ),
      );
    },
  },
  //usecases
  usecases: (
    container: DIContainer,
    config: {
      basicAuth: ConstructorParameters<typeof BasicAuthUseCase>[0]["config"];
    },
  ) => {
    container.registerProvider(
      defineProvider(deps.UserProfileUseCase, {
        dependencies: {
          transactionManager: deps.TransactionManager,
          userRepository: deps.UserRepository,
        },
        factory: (deps) => new UserProfileUseCase(deps),
      }),
    );
    container.registerProvider(
      defineProvider(deps.DocumentManagementUseCase, {
        dependencies: {
          transactionManager: deps.TransactionManager,
          documentRepository: deps.DocumentRepository,
        },
        factory: (deps) => new DocumentManagementUseCase(deps),
      }),
    );
    container.registerProvider(
      defineProvider(deps.DocumentUploadUseCase, {
        dependencies: {
          transactionManager: deps.TransactionManager,
          documentRepository: deps.DocumentRepository,
          documentStorage: deps.DocumentStorage,
          metadataExtractor: deps.DocumentMetadataExtractor,
          analysisQueue: deps.DocumentAnalysisQueue,
        },
        factory: (deps) => new DocumentUploadUseCase(deps),
      }),
    );
    container.registerProvider(
      defineProvider(deps.ChatSessionUseCase, {
        dependencies: {
          transactionManager: deps.TransactionManager,
          chatSessionRepository: deps.ChatSessionRepository,
          chatMessageRepository: deps.ChatMessageRepository,
          documentRepository: deps.DocumentRepository,
          userRepository: deps.UserRepository,
        },
        factory: (deps) => new ChatSessionUseCase(deps),
      }),
    );
    container.registerProvider(
      defineProvider(deps.ChatWithAIUseCase, {
        dependencies: {
          transactionManager: deps.TransactionManager,
          chatSessionRepository: deps.ChatSessionRepository,
          chatMessageRepository: deps.ChatMessageRepository,
          documentRepository: deps.DocumentRepository,
          userRepository: deps.UserRepository,
          aiModulePort: deps.AIModulePort,
          textCorrectionPort: deps.TextCorrectionPort,
        },
        factory: (deps) => new ChatWithAIUseCase(deps),
      }),
    );
    container.registerProvider(
      basicAuthProviders.BasicAuthUseCase(deps.TransactionManager, config.basicAuth),
    );
  },

  // ports
  ports: {
    AIModulePort: {
      api: definePortProvider(deps.AIModulePort, APIAIModulePort),
      mock: definePortProvider(deps.AIModulePort, MockAIModule),
    },
    DocumentAnalysisQueue: {
      mock: definePortProvider(deps.DocumentAnalysisQueue, MockDocumentAnalysisQueue),
      awsBatch: definePortProvider(deps.DocumentAnalysisQueue, AwsBatchDocumentAnalysisQueue),
    },
    DocumentMetadataExtractor: {
      pdfjs: definePortProvider(
        deps.DocumentMetadataExtractor,
        PdfjsMetadataExtractorProcessorImpl,
      ),
    },
    DocumentStorage: {
      local: definePortProvider(deps.DocumentStorage, LocalDocumentStorage),
      s3: definePortProvider(deps.DocumentStorage, S3DocumentStorage),
    },
    TextCorrectionPort: {
      azureOpenAI: definePortProvider(deps.TextCorrectionPort, AzureOpenAIMessageCorrection),
      mock: definePortProvider(deps.TextCorrectionPort, MockTextCorrectionPort),
    },
  },
};
