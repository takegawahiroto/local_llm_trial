import type { BasicAuthInfoRepository, BasicAuthUseCase } from "@repo/basic-auth";
import {
  AsyncLocalStorageTransactionManager,
  type TransactionAdapter,
  type TransactionManager,
} from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/infra/dynamodb";

import { createBasicAuthUseCase, FixedBasicAuthInfoRepository } from "@repo/basic-auth";

import type { ChatMessageRepository, ChatSessionRepository } from "./domain/chat/repository.js";
import type { DocumentRepository } from "./domain/document/repository.js";
import type { UserRepository } from "./domain/user/repository.js";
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
import { argon2PasswordHasher } from "@repo/basic-auth/infra/password-hasher-argon2";
import { minimum8CharsPasswordPolicy } from "@repo/basic-auth/infra/password-policy-min8chars";

// Transaction Management
export async function createDynamoDBTransactionManager(
  client: import("@aws-sdk/lib-dynamodb").DynamoDBDocumentClient,
): Promise<{
  transactionManager: TransactionManager;
  transactionAdapter: TransactionAdapter<DynamoDBTransaction>;
}> {
  const { TransactionalDynamoDB } = await import("@repo/shared/infra/dynamodb");
  const marker = Symbol("DynamoDBTransactionManager");

  const transactionManager = new AsyncLocalStorageTransactionManager<DynamoDBTransaction>(
    new TransactionalDynamoDB(client),
    marker,
  );

  return {
    transactionManager,
    transactionAdapter: transactionManager,
  };
}

// Repository Factory Functions
export async function createRepositories(
  transactionAdapter: TransactionAdapter<DynamoDBTransaction>,
  tableNames: {
    chatSession: string;
    chatMessage: string;
    document: string;
    user: string;
    basicAuthInfo: string;
  },
): Promise<{
  chatSessionRepository: ChatSessionRepository;
  chatMessageRepository: ChatMessageRepository;
  documentRepository: DocumentRepository;
  userRepository: UserRepository;
  basicAuthInfoRepository: Awaited<
    ReturnType<
      Awaited<
        ReturnType<typeof import("@repo/basic-auth")["createBasicAuthInfoRepositories"]>
      >["dynamoDB"]
    >
  >;
}> {
  const dynamodb = await import("./infra/db-dynamodb/index.js");

  const basicAuthRepos = await import("@repo/basic-auth").then((m) =>
    m.createBasicAuthInfoRepositories(),
  );
  const basicAuthInfoRepository = await basicAuthRepos.dynamoDB(
    transactionAdapter,
    tableNames.basicAuthInfo,
  );

  return {
    chatSessionRepository: new dynamodb.DynamoDBChatSessionRepository(
      transactionAdapter,
      tableNames.chatSession,
    ),
    chatMessageRepository: new dynamodb.DynamoDBChatMessageRepository(
      transactionAdapter,
      tableNames.chatMessage,
    ),
    documentRepository: new dynamodb.DynamoDBDocumentRepository(
      transactionAdapter,
      tableNames.document,
    ),
    userRepository: new dynamodb.DynamoDBUserRepository(transactionAdapter, tableNames.user),
    basicAuthInfoRepository,
  };
}

// UseCase Factory Functions - Individual
export function createUserProfileUseCase(deps: {
  transactionManager: TransactionManager;
  userRepository: UserRepository;
}) {
  return new UserProfileUseCase(deps);
}

export function createDocumentManagementUseCase(deps: {
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
  documentStorage: DocumentStorage;
}) {
  return new DocumentManagementUseCase(deps);
}

export function createDocumentUploadUseCase(deps: {
  transactionManager: TransactionManager;
  documentRepository: DocumentRepository;
  documentStorage: DocumentStorage;
  metadataExtractor: DocumentMetadataExtractor;
  analysisQueue: DocumentAnalysisQueue;
}) {
  return new DocumentUploadUseCase(deps);
}

export function createChatSessionUseCase(deps: {
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  chatMessageRepository: ChatMessageRepository;
  documentRepository: DocumentRepository;
  userRepository: UserRepository;
}) {
  return new ChatSessionUseCase(deps);
}

export function createChatWithAIUseCase(deps: {
  transactionManager: TransactionManager;
  chatSessionRepository: ChatSessionRepository;
  chatMessageRepository: ChatMessageRepository;
  documentRepository: DocumentRepository;
  userRepository: UserRepository;
  aiModulePort: AIModulePort;
  textCorrectionPort: TextCorrectionPort;
}) {
  return new ChatWithAIUseCase(deps);
}

// UseCase Factory Functions - All at once
export async function createAllUseCases(deps: {
  transactionManager: TransactionManager;
  repositories: {
    chatSessionRepository: ChatSessionRepository;
    chatMessageRepository: ChatMessageRepository;
    documentRepository: DocumentRepository;
    userRepository: UserRepository;
    basicAuthInfoRepository: Awaited<
      ReturnType<
        Awaited<
          ReturnType<typeof import("@repo/basic-auth")["createBasicAuthInfoRepositories"]>
        >["dynamoDB"]
      >
    >;
  };
  ports: {
    aiModulePort: AIModulePort;
    documentAnalysisQueue: DocumentAnalysisQueue;
    documentMetadataExtractor: DocumentMetadataExtractor;
    documentStorage: DocumentStorage;
    textCorrectionPort: TextCorrectionPort;
  };
  basicAuthType?:
    | { type: "db" }
    | { type: "fixed"; users: { username: string; password: string }[] };
  basicAuthConfig: ConstructorParameters<typeof BasicAuthUseCase>[0]["config"];
}) {
  const passwordHasher = argon2PasswordHasher;
  const passwordPolicy = minimum8CharsPasswordPolicy;
  let basicAuthRepo: BasicAuthInfoRepository = deps.repositories.basicAuthInfoRepository;
  if (deps.basicAuthType?.type === "fixed") {
    const authInfo = [];
    for (const user of deps.basicAuthType.users) {
      const { hashedPassword, salt } = await passwordHasher.hashPassword(user.password);
      authInfo.push({
        userId: user.username,
        username: user.username,
        hashedPassword,
        salt,
      });
    }
    const fixedRepo = new FixedBasicAuthInfoRepository(authInfo);
    basicAuthRepo = fixedRepo;
  }
  const basicAuthUseCase = await createBasicAuthUseCase({
    transactionManager: deps.transactionManager,
    basicAuthInfoRepository: basicAuthRepo,
    passwordPolicy,
    passwordHasher,
    config: deps.basicAuthConfig,
  });

  return {
    userProfileUseCase: createUserProfileUseCase({
      transactionManager: deps.transactionManager,
      userRepository: deps.repositories.userRepository,
    }),
    documentManagementUseCase: createDocumentManagementUseCase({
      transactionManager: deps.transactionManager,
      documentRepository: deps.repositories.documentRepository,
      documentStorage: deps.ports.documentStorage,
    }),
    documentUploadUseCase: createDocumentUploadUseCase({
      transactionManager: deps.transactionManager,
      documentRepository: deps.repositories.documentRepository,
      documentStorage: deps.ports.documentStorage,
      metadataExtractor: deps.ports.documentMetadataExtractor,
      analysisQueue: deps.ports.documentAnalysisQueue,
    }),
    chatSessionUseCase: createChatSessionUseCase({
      transactionManager: deps.transactionManager,
      chatSessionRepository: deps.repositories.chatSessionRepository,
      chatMessageRepository: deps.repositories.chatMessageRepository,
      documentRepository: deps.repositories.documentRepository,
      userRepository: deps.repositories.userRepository,
    }),
    chatWithAIUseCase: createChatWithAIUseCase({
      transactionManager: deps.transactionManager,
      chatSessionRepository: deps.repositories.chatSessionRepository,
      chatMessageRepository: deps.repositories.chatMessageRepository,
      documentRepository: deps.repositories.documentRepository,
      userRepository: deps.repositories.userRepository,
      aiModulePort: deps.ports.aiModulePort,
      textCorrectionPort: deps.ports.textCorrectionPort,
    }),
    basicAuthUseCase,
  };
}

// Port Factory Functions (async with dynamic imports)
export async function createAIModulePorts() {
  return {
    api: async (
      config: ConstructorParameters<
        typeof import("./infra/ports/ai-module/api-ai-module.ts").APIAIModulePort
      >[0],
    ): Promise<AIModulePort> => {
      const { APIAIModulePort } = await import("./infra/ports/ai-module/api-ai-module.js");
      return new APIAIModulePort(config);
    },
    mock: async (): Promise<AIModulePort> => {
      const { MockAIChatModule } = await import("./infra/ports/ai-module/mock-ai-module.js");
      return new MockAIChatModule();
    },
  };
}

export async function createDocumentAnalysisQueuePorts() {
  return {
    mock: async (): Promise<DocumentAnalysisQueue> => {
      const { MockDocumentAnalysisQueue } = await import(
        "./infra/ports/document-analyzer/mock-document-analyzer.js"
      );
      return new MockDocumentAnalysisQueue();
    },
    awsBatch: async (
      config: ConstructorParameters<
        typeof import("./infra/ports/document-analyzer/aws-batch-document-analyzer.ts").AwsBatchDocumentAnalysisQueue
      >[0],
    ): Promise<DocumentAnalysisQueue> => {
      const { AwsBatchDocumentAnalysisQueue } = await import(
        "./infra/ports/document-analyzer/aws-batch-document-analyzer.js"
      );
      return new AwsBatchDocumentAnalysisQueue(config);
    },
  };
}

export async function createDocumentMetadataExtractorPorts() {
  return {
    pdfjs: async (): Promise<DocumentMetadataExtractor> => {
      const { PdfjsMetadataExtractorProcessorImpl } = await import(
        "./infra/ports/document-metadata/pdfjs-document-metadata.js"
      );
      return new PdfjsMetadataExtractorProcessorImpl();
    },
  };
}

export async function createDocumentStoragePorts() {
  return {
    local: async (
      config: ConstructorParameters<
        typeof import("./infra/ports/document-storage/local-document-storage.ts").LocalDocumentStorage
      >[0],
    ): Promise<DocumentStorage> => {
      const { LocalDocumentStorage } = await import(
        "./infra/ports/document-storage/local-document-storage.js"
      );
      return new LocalDocumentStorage(config);
    },
    s3: async (
      config: ConstructorParameters<
        typeof import("./infra/ports/document-storage/s3-document-storage.ts").S3DocumentStorage
      >[0],
    ): Promise<DocumentStorage> => {
      const { S3DocumentStorage } = await import(
        "./infra/ports/document-storage/s3-document-storage.js"
      );
      return new S3DocumentStorage(config);
    },
  };
}

export async function createTextCorrectionPorts() {
  return {
    azureOpenAI: async (
      config: ConstructorParameters<
        typeof import("./infra/ports/text-correction/azure-openai-text-correction.ts").AzureOpenAIMessageCorrection
      >[0],
    ): Promise<TextCorrectionPort> => {
      const { AzureOpenAIMessageCorrection } = await import(
        "./infra/ports/text-correction/azure-openai-text-correction.js"
      );
      return new AzureOpenAIMessageCorrection(config);
    },
    mock: async (): Promise<TextCorrectionPort> => {
      const { MockTextCorrectionPort } = await import(
        "./infra/ports/text-correction/mock-text-correction.js"
      );
      return new MockTextCorrectionPort();
    },
  };
}
