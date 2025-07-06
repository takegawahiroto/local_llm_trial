import {
  createCredentialChain,
  fromEnv,
  fromIni,
  fromInstanceMetadata,
} from "@aws-sdk/credential-providers";
import { registerBasicAuthDependencies, type UserAuthInfo } from "@repo/basic-auth";
import { argon2PasswordHasher } from "@repo/basic-auth/infra/password-hasher-argon2";
import { minimum8CharsPasswordPolicy } from "@repo/basic-auth/infra/password-policy-min8chars";
import {
  type AIModulePort,
  type DocumentAnalysisQueue,
  type DocumentMetadataExtractor,
  type DocumentStorage,
  dynamodbConfig,
  registerDynamoDbDependencies,
  type TextCorrectionPort,
  updateAnalysisResult,
} from "@repo/core";
import { APIAIModulePort } from "@repo/core/infra/ai-module/python-api-ai-module";
import { AwsBatchDocumentAnalysisQueue } from "@repo/core/infra/document-analyzer/aws-batch-document-analyzer";
import { PdfjsMetadataExtractorProcessorImpl } from "@repo/core/infra/document-metadata/pdfjs-document-metadata";
import { S3DocumentStorage } from "@repo/core/infra/document-storage/s3-document-storage";
import { AzureOpenAIMessageCorrection } from "@repo/core/infra/text-correction/azure-openai-text-correction";
import {
  bindPartial,
  type DependencyToken,
  type DIContainer,
  type ResolvedDependencies,
} from "@repo/shared";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import { DockerDocumentAnalysisQueue } from "./infra/document-analyzer/docker-document-analyzer.js";

export type CoreTokens = ReturnType<typeof registerCoreDependencies>;
export type CoreDependencies = ResolvedDependencies<CoreTokens>;

export const coreConfigSchema = dynamodbConfig.extend({
  s3EndpointUrl: z.string().optional(),
  internalApiBaseUrl: z.string().url(),

  aiModule: z.object({
    baseUrl: z.string().url(),
  }),
  documentAnalysisQueue: z.object({
    type: z.literal("aws-batch"),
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
    azureOpenAIApiKey: z.string().min(1),
    azureOpenAIApiVersion: z.string().min(1),
    cacheBucketName: z.string().min(1),
    cachePrefix: z.string().optional().default("text-correction-cache/"),
  }),

  basicAuthTableName: z.string().min(1),
});

export type CoreConfig = z.infer<typeof coreConfigSchema>;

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
        bedrockRegion: config.documentAnalysisQueue.bedrockRegion,
        bedrockModelId: config.documentAnalysisQueue.bedrockModelId,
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

export const overrideLocalDevDependencies = (container: DIContainer, coreTokens: CoreTokens) => {
  container.override(coreTokens.documentAnalysisQueue, {
    dependencies: {
      config: coreTokens.config,
      documentRepository: coreTokens.documentRepository,
      transactionManager: coreTokens.transactionManager,
    },
    factory: async ({ config, documentRepository, transactionManager }) => {
      return new DockerDocumentAnalysisQueue({
        bedrockRegion: config.documentAnalysisQueue.bedrockRegion,
        bedrockModelId: config.documentAnalysisQueue.bedrockModelId,
        updateAnalysisResultUsecase: bindPartial(updateAnalysisResult, {
          documentRepository,
          transactionManager,
        }),
      });
    },
  });
};
