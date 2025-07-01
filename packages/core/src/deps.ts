import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { fromEnv } from "@aws-sdk/credential-provider-env";
import {
  createCredentialChain,
  fromIni,
  fromInstanceMetadata,
} from "@aws-sdk/credential-providers";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { registerBasicAuthDependencies } from "@repo/basic-auth";
import { argon2PasswordHasher } from "@repo/basic-auth/infra/password-hasher-argon2";
import { minimum8CharsPasswordPolicy } from "@repo/basic-auth/infra/password-policy-min8chars";
import type { DependencyToken, DIContainer } from "@repo/shared";
import {
  AsyncLocalStorageTransactionManager,
  type TransactionAdapter,
  type TransactionManager,
} from "@repo/shared";
import { type DynamoDBTransaction, TransactionalDynamoDB } from "@repo/shared/infra/dynamodb";
import { z } from "zod";
import { DynamoDBChatMessageRepository } from "./infra/db-dynamodb/chat-message-repository.js";
import { DynamoDBChatSessionRepository } from "./infra/db-dynamodb/chat-session-repository.js";
import { DynamoDBDocumentRepository } from "./infra/db-dynamodb/document-repository.js";
import { DynamoDBUserRepository } from "./infra/db-dynamodb/user-repository.js";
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

export const coreConfigSchema = z.object({
  s3EndpointUrl: z.string().optional(),
  dynamoDBEndpointUrl: z.string().optional(),
  internalApiBaseUrl: z.string().url(), 

  dynamoDBTableNames: z.object({
    chatSession: z.string(),
    chatMessage: z.string(),
    document: z.string(),
    user: z.string(),
    basicAuthInfo: z.string(),
  }),
  aiModule: z.union([
    z.object({ type: z.literal("api"), baseUrl: z.string() }),
    z.object({ type: z.literal("mock") }),
  ]),
  documentAnalysisQueue: z.union([
    z.object({
      type: z.literal("aws-batch"),
      jobDefinition: z.string(),
      jobQueue: z.string(),
    }),
    z.object({ type: z.literal("mock") }),
    z.object({
      type: z.literal("local"),
      cwd: z.string(),
      bedrockRegion: z.string(),
      bedrockModelId: z.string(),
    }),
  ]),
  documentMetadataExtractor: z.object({ type: z.literal("pdfjs") }).optional(),
  documentStorage: z.union([
    z.object({ type: z.literal("s3"), bucketName: z.string(), prefix: z.string() }),
    z.object({ type: z.literal("local"), baseDir: z.string() }),
  ]),
  textCorrection: z.union([
    z.object({
      type: z.literal("azure-openai"),
      azureOpenAIEndpoint: z.string().url(),
      azureOpenAIModel: z.string().min(1),
      azureOpenAIApiKey: z.string().min(1),
      azureOpenAIApiVersion: z.string().min(1),
      cacheBucketName: z.string().min(1),
      cachePrefix: z.string().optional().default("text-correction-cache/"),
    }),
    z.object({ type: z.literal("mock") }),
  ]),
});

export const registerCoreDependencies = (
  container: DIContainer,
  config: z.infer<typeof coreConfigSchema>,
) => {
  // 一旦バックエンドでしか使わないので、共通で設定
  const awsCreds = createCredentialChain(fromEnv(), fromIni(), fromInstanceMetadata());
  const ddb = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      credentials: awsCreds,
      endpoint: config.dynamoDBEndpointUrl,
    }),
    {
      marshallOptions: {
        removeUndefinedValues: true,
      },
    },
  );
  const dynamodbDocClient = container.registerValue(ddb);

  const txManager = new AsyncLocalStorageTransactionManager<DynamoDBTransaction>(
    new TransactionalDynamoDB(ddb),
  );

  const transactionManager = container.registerValue(txManager as TransactionManager);
  const transactionAdapter = container.registerValue(
    txManager as TransactionAdapter<DynamoDBTransaction>,
  );

  const userRepository = container.register({
    key: "UserRepository",
    dependencies: { transactionAdapter },
    factory: async (deps) => {
      return new DynamoDBUserRepository(deps.transactionAdapter, config.dynamoDBTableNames.user);
    },
  });
  const documentRepository = container.register({
    key: "DocumentRepository",
    dependencies: { transactionAdapter },
    factory: async (deps) => {
      return new DynamoDBDocumentRepository(
        deps.transactionAdapter,
        config.dynamoDBTableNames.document,
      );
    },
  });
  const chatSessionRepository = container.register({
    key: "ChatSessionRepository",
    dependencies: { transactionAdapter },
    factory: async (deps) => {
      return new DynamoDBChatSessionRepository(
        deps.transactionAdapter,
        config.dynamoDBTableNames.chatSession,
      );
    },
  });
  const chatMessageRepository = container.register({
    key: "ChatMessageRepository",
    dependencies: { transactionAdapter },
    factory: async (deps) => {
      return new DynamoDBChatMessageRepository(
        deps.transactionAdapter,
        config.dynamoDBTableNames.chatMessage,
      );
    },
  });

  const registerPort = <U>() => {
    // biome-ignore lint/suspicious/noExplicitAny: 型推論のためany
    return <T extends new (...args: any[]) => any>(
      clz: () => Promise<T>,
      params: ConstructorParameters<T>,
    ): DependencyToken<U> =>
      container.register({
        key: clz.name,
        dependencies: {},
        factory: async () => {
          return new (await clz())(...params);
        },
      });
  };

  const aiModulePort = (() => {
    if (config.aiModule.type === "api") {
      return registerPort<AIModulePort>()(
        () => import("./infra/ports/ai-module/api-ai-module.js").then((m) => m.APIAIModulePort),
        [{ baseUrl: config.aiModule.baseUrl }],
      );
    } else if (config.aiModule.type === "mock") {
      return registerPort<AIModulePort>()(
        () => import("./infra/ports/ai-module/mock-ai-module.js").then((m) => m.MockAIChatModule),
        [],
      );
    }
    throw new Error(`Unsupported AI module type: ${config.aiModule}`);
  })();

  // documentAnalysisQueueは他のUseCaseの後で登録する必要があるため、後で定義

  const documentMetadataExtractor = registerPort<DocumentMetadataExtractor>()(
    () =>
      import("./infra/ports/document-metadata/pdfjs-document-metadata.js").then(
        (m) => m.PdfjsMetadataExtractorProcessorImpl,
      ),
    [],
  );

  const documentStorage = (() => {
    if (config.documentStorage.type === "s3") {
      return registerPort<DocumentStorage>()(
        () =>
          import("./infra/ports/document-storage/s3-document-storage.js").then(
            (m) => m.S3DocumentStorage,
          ),
        [{ ...config.documentStorage, endpointUrl: config.s3EndpointUrl, credentials: awsCreds }],
      );
    } else if (config.documentStorage.type === "local") {
      return registerPort<DocumentStorage>()(
        () =>
          import("./infra/ports/document-storage/local-document-storage.js").then(
            (m) => m.LocalDocumentStorage,
          ),
        [config.documentStorage.baseDir],
      );
    }
    throw new Error(`Unsupported document storage type: ${config.documentStorage}`);
  })();

  const textCorrection = (() => {
    if (config.textCorrection.type === "mock") {
      return registerPort<TextCorrectionPort>()(
        () =>
          import("./infra/ports/text-correction/mock-text-correction.js").then(
            (m) => m.MockTextCorrectionPort,
          ),
        [],
      );
    } else if (config.textCorrection.type === "azure-openai") {
      return registerPort<TextCorrectionPort>()(
        () =>
          import("./infra/ports/text-correction/azure-openai-text-correction.js").then(
            (m) => m.AzureOpenAIMessageCorrection,
          ),
        [
          {
            azureOpenAIApiKey: config.textCorrection.azureOpenAIApiKey,
            azureOpenAIEndpoint: config.textCorrection.azureOpenAIEndpoint,
            azureOpenAIModel: config.textCorrection.azureOpenAIModel,
            azureOpenAIApiVersion: config.textCorrection.azureOpenAIApiVersion,
            bucketName: config.textCorrection.cacheBucketName,
            cachePrefix: config.textCorrection.cachePrefix,
            s3EndpointUrl: config.s3EndpointUrl,
            awsCredentials: awsCreds,
          },
        ],
      );
    }
    throw new Error(`Unsupported text correction type: ${config.textCorrection}`);
  })();

  const userProfileUseCase = container.register({
    key: "UserProfileUseCase",
    dependencies: {
      transactionManager,
      userRepository: userRepository,
    },
    factory: async (deps) => new UserProfileUseCase(deps),
  });
  const documentManagementUseCase = container.register({
    key: "DocumentManagementUseCase",
    dependencies: {
      transactionManager,
      documentRepository: documentRepository,
      documentStorage: documentStorage,
    },
    factory: async (deps) => new DocumentManagementUseCase(deps),
  });
  // documentAnalysisQueueをdocumentManagementUseCaseの後に登録
  const documentAnalysisQueue = (() => {
    if (config.documentAnalysisQueue.type === "aws-batch") {
      return container.register({
        key: "DocumentAnalysisQueue",
        dependencies: {},
        factory: async () => {
          const { AwsBatchDocumentAnalysisQueue } = await import(
            "./infra/ports/document-analyzer/aws-batch-document-analyzer.js"
          );
          if (config.documentAnalysisQueue.type === "aws-batch") {
            return new AwsBatchDocumentAnalysisQueue({
              ...config.documentAnalysisQueue,
              credentials: awsCreds,
            }) as DocumentAnalysisQueue;
          }
          throw new Error("Invalid config type for AwsBatchDocumentAnalysisQueue");
        },
      });
    } else if (config.documentAnalysisQueue.type === "mock") {
      return container.register({
        key: "DocumentAnalysisQueue",
        dependencies: { documentManagementUseCase },
        factory: async ({ documentManagementUseCase }) => {
          const { MockDocumentAnalysisQueue } = await import(
            "./infra/ports/document-analyzer/mock-document-analyzer.js"
          );
          return new MockDocumentAnalysisQueue(documentManagementUseCase) as DocumentAnalysisQueue;
        },
      });
    } else if (config.documentAnalysisQueue.type === "local") {
      return container.register({
        key: "DocumentAnalysisQueue",
        dependencies: { documentManagementUseCase },
        factory: async (_deps) => {
          const { LocalDocumentAnalysisQueue } = await import(
            "./infra/ports/document-analyzer/local-document-analyzer.js"
          );
          if (config.documentAnalysisQueue.type === "local") {
            return new LocalDocumentAnalysisQueue({
              ...config.documentAnalysisQueue,
              s3Endpoint: config.s3EndpointUrl,
              internalApiBaseUrl: config.internalApiBaseUrl,
            }) as DocumentAnalysisQueue;
          }
          throw new Error("Invalid config type for LocalDocumentAnalysisQueue");
        },
      });
    }
    throw new Error(`Unsupported document analysis queue type: ${config.documentAnalysisQueue}`);
  })();

  const documentUploadUseCase = container.register({
    key: "DocumentUploadUseCase",
    dependencies: {
      transactionManager,
      documentRepository: documentRepository,
      documentStorage: documentStorage,
      metadataExtractor: documentMetadataExtractor,
      analysisQueue: documentAnalysisQueue,
    },
    factory: async (deps) => {
      return new DocumentUploadUseCase(deps);
    },
  });

  const chatSessionUseCase = container.register({
    key: "ChatSessionUseCase",
    dependencies: {
      transactionManager,
      chatSessionRepository: chatSessionRepository,
      chatMessageRepository: chatMessageRepository,
      documentRepository: documentRepository,
      userRepository: userRepository,
    },
    factory: async (deps) => new ChatSessionUseCase(deps),
  });

  const chatWithAIUseCase = container.register({
    key: "ChatWithAIUseCase",
    dependencies: {
      transactionManager,
      chatSessionRepository: chatSessionRepository,
      chatMessageRepository: chatMessageRepository,
      documentRepository: documentRepository,
      userRepository: userRepository,
      aiModulePort: aiModulePort,
      textCorrectionPort: textCorrection,
    },
    factory: async (deps) => new ChatWithAIUseCase(deps),
  });

  const basicAuthDeps = registerBasicAuthDependencies(container, {
    passwordHasher: container.registerValue(argon2PasswordHasher),
    passwordPolicy: container.registerValue(minimum8CharsPasswordPolicy),
    repository: {
      type: "dynamoDB",
      adapter: transactionAdapter,
      tableName: config.dynamoDBTableNames.basicAuthInfo,
    },
    transactionManager: transactionManager,
  });

  return {
    dynamodbDocClient,

    transactionManager,
    transactionAdapter,
    userProfileUseCase,
    documentManagementUseCase,
    documentUploadUseCase,
    chatSessionUseCase,
    chatWithAIUseCase,
    userRepository,
    documentRepository,
    chatSessionRepository,
    chatMessageRepository,

    aiModulePort,
    documentAnalysisQueue,
    documentMetadataExtractor,
    documentStorage,
    textCorrectionPort: textCorrection,

    ...basicAuthDeps,
  };
};
