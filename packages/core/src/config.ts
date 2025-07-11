import type { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  createCredentialChain,
  fromEnv,
  fromIni,
  fromInstanceMetadata,
} from "@aws-sdk/credential-providers";
import { registerBasicAuthDependencies, type UserAuthInfo } from "@repo/basic-auth";
import { basicAuthInfoTable } from "@repo/basic-auth/infra/db-dynamodb";
import { argon2PasswordHasher } from "@repo/basic-auth/infra/password-hasher-argon2";
import { minimum8CharsPasswordPolicy } from "@repo/basic-auth/infra/password-policy-min8chars";
import type {
  AIModulePort,
  DocumentAnalysisQueue,
  DocumentMetadataExtractor,
  DocumentStorage,
  TextCorrectionPort,
} from "@repo/core";
import { APIAIModulePort } from "@repo/core/infra/ai-module/python-api-ai-module";
import { AwsBatchDocumentAnalysisQueue } from "@repo/core/infra/document-analyzer/aws-batch-document-analyzer";
import { PdfjsMetadataExtractorProcessorImpl } from "@repo/core/infra/document-metadata/pdfjs-document-metadata";
import { S3DocumentStorage } from "@repo/core/infra/document-storage/s3-document-storage";
import { AzureOpenAIMessageCorrection } from "@repo/core/infra/text-correction/azure-openai-text-correction";
import type { DependencyToken, DIContainer, ResolvedDependencies } from "@repo/shared";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import { dynamodbConfig, registerDynamoDbDependencies } from "./infra/db-dynamodb/config.js";
import {
  ChatMessageTable,
  ChatSessionTable,
  DocumentTable,
  UserTable,
} from "./infra/db-dynamodb/schema.js";
import { LocalDocumentAnalysisQueue } from "./infra/document-analyzer/local-document-analyer.js";
import { refEnv } from "@repo/shared/config";

export type CoreTokens = ReturnType<typeof registerCoreDependencies>;
export type CoreDependencies = ResolvedDependencies<CoreTokens>;

export const coreConfigSchema = dynamodbConfig.extend({
  s3EndpointUrl: z.string().optional(),
  internalApiBaseUrl: z.string().url(),

  aiModule: z.object({
    baseUrl: z.string().url(),
  }),
  documentAnalysisQueue: z.object({
    jobDefinition: z.string(),
    jobQueue: z.string(),
    bedrockRegion: z.string(),
    bedrockModelId: z.string(),
  }),

  documentStorage: z.object({ bucketName: z.string(), prefix: z.string() }),
  textCorrection: z.object({
    type: z.literal("azure-openai"),
    azureOpenAIEndpoint: z.string().url(),
    azureOpenAIModel: z.string().min(1),
    azureOpenAIApiKey: refEnv("AZURE_OPENAI_API_KEY"),
    azureOpenAIApiVersion: z.string().min(1),
    cacheBucketName: z.string().min(1),
    cachePrefix: z.string().optional().default("text-correction-cache/"),
  }),

  basicAuthTableName: z.string().min(1),
});

export const coreEnvSchema = z.object({
  AZURE_OPENAI_API_KEY: z.string().min(1),
});

export type CoreConfig = z.infer<typeof coreConfigSchema>;

/**
 * coreパッケージの依存関係をDIコンテナに登録する
 * @param container DIコンテナ
 * @param coreConfigInput CoreConfigの入力
 * @return 依存を取得するためのトークン
 */
export const registerCoreDependencies = (container: DIContainer, coreConfigInput: CoreConfig) => {
  const config = coreConfigSchema.parse(coreConfigInput);

  const configToken = container.registerConst("CoreConfig", config);

  const awsCreds = createCredentialChain(fromEnv(), fromIni(), fromInstanceMetadata());
  const {
    chatMessageRepository,
    chatSessionRepository,
    documentRepository,
    transactionAdapter,
    dynamodbDocClient,
    transactionManager,
    userRepository,
  } = registerDynamoDbDependencies(container, configToken);

  const registerPort = <U>() => {
    // biome-ignore lint/suspicious/noExplicitAny: 型推論のためany
    return <T extends new (...args: any[]) => any>(
      clz: T,
      params: ConstructorParameters<T>,
    ): DependencyToken<U> =>
      container.register({
        key: clz.name,
        factory: async () => {
          return new clz(...params);
        },
      });
  };

  const aiModulePort = registerPort<AIModulePort>()(APIAIModulePort, [
    {
      pythonApiUrl: config.aiModule.baseUrl,
    },
  ]);
  const documentMetadataExtractor = registerPort<DocumentMetadataExtractor>()(
    PdfjsMetadataExtractorProcessorImpl,
    [],
  );

  const documentStorage = registerPort<DocumentStorage>()(S3DocumentStorage, [
    {
      ...config.documentStorage,
      endpointUrl: config.s3EndpointUrl,
      credentials: awsCreds,
    },
  ]);

  const documentAnalysisQueue = registerPort<DocumentAnalysisQueue>()(
    AwsBatchDocumentAnalysisQueue,
    [
      {
        jobDefinition: config.documentAnalysisQueue.jobDefinition,
        jobQueue: config.documentAnalysisQueue.jobQueue,
        credentials: awsCreds,
      },
    ],
  );

  const textCorrectionPort = registerPort<TextCorrectionPort>()(AzureOpenAIMessageCorrection, [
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
  ]);

  const basicAuthDeps = registerBasicAuthDependencies(container, {
    repository: {
      type: "dynamoDB",
      adapter: transactionAdapter,
      tableName: config.basicAuthTableName,
    },
    transactionManager: transactionManager,
    passwordCache: container.registerConst(
      "BasicAuthPasswordCache",
      new LRUCache<string, UserAuthInfo>({ max: 1500, ttl: 1000 * 60 * 15 }),
    ),
    passwordHasher: container.registerConst("BasicAuthPasswordHasher", argon2PasswordHasher),
    passwordPolicy: container.registerConst("BasicAuthPasswordPolicy", minimum8CharsPasswordPolicy),
  });

  const tokens = {
    transactionManager,
    transactionAdapter,
    userRepository,
    documentRepository,
    chatSessionRepository,
    chatMessageRepository,

    aiModulePort,
    documentAnalysisQueue,
    documentMetadataExtractor,
    documentStorage,
    textCorrectionPort,
  };

  return {
    config: configToken,
    dynamodbDocClient,
    ...tokens,
    ...basicAuthDeps,
  };
};

/**
 * ローカル開発環境用の依存関係を上書きする
 * @param container DIコンテナ
 * @param config CoreConfig
 * @return 依存を取得するためのトークン
 * */
export const overrideCoreLocalDependencies = (
  container: DIContainer,
  coreTokens: ReturnType<typeof registerCoreDependencies>,
) => {
  container.overrideConst(coreTokens.documentAnalysisQueue, new LocalDocumentAnalysisQueue());
};

/**
 * テスト用のDynamoDBテーブルを作成する
 *
 * @param ddbClient DynamoDBクライアント
 * @param config CoreConfig
 * @return テーブル削除用の関数
 */
export const createTablesForTesting = async (ddbClient: DynamoDBClient, config: CoreConfig) => {
  // DynamoDBテーブル作成
  const deleteTables: (() => Promise<void>)[] = [];
  for (const [name, schema] of Object.entries({
    [config.dynamoDBTableNames.user]: UserTable,
    [config.dynamoDBTableNames.chatSession]: ChatSessionTable,
    [config.dynamoDBTableNames.chatMessage]: ChatMessageTable,
    [config.dynamoDBTableNames.document]: DocumentTable,
    [config.basicAuthTableName]: basicAuthInfoTable,
  })) {
    deleteTables.push(await schema.createTestTable(ddbClient, name));
  }
  return async () => {
    await Promise.all(deleteTables.map((deleteTable) => deleteTable()));
  };
};
