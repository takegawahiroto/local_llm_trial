import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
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
  loadLocalEnvConfig,
  registerDynamoDbDependencies,
  type TextCorrectionPort,
  updateAnalysisResult,
} from "@repo/core";
import { PdfjsMetadataExtractorProcessorImpl } from "@repo/core/infra/ports/document-metadata/pdfjs-document-metadata";
import { S3DocumentStorage } from "@repo/core/infra/ports/document-storage/s3-document-storage";
import { AzureOpenAIMessageCorrection } from "@repo/core/infra/ports/text-correction/azure-openai-text-correction";
import { APIAIModulePort } from "@repo/python-api-ai-module";
import {
  AwsBatchDocumentAnalysisQueue,
  LocalDocumentAnalysisQueue,
} from "@repo/python-document-parser";
import { bindPartial, type DependencyToken, DIContainer, resolveAll } from "@repo/shared";
import { LRUCache } from "lru-cache";
import { z } from "zod";

export type AllDeps = Awaited<ReturnType<ReturnType<typeof registerDependencies>["resolveAll"]>>;

export const apiConfigSchema = dynamodbConfig.extend({
  s3EndpointUrl: z.string().optional(),
  internalApiBaseUrl: z.string().url(),

  aiModule: z.object({
    baseUrl: z.string().url(),
    azureOpenAIEndpoint: z.string().url(),
    azureOpenAIApiVersion: z.string().min(1),
    azureOpenAIModelGPT4O: z.string().min(1),
    azureOpenAIModelGPT4OMini: z.string().min(1),
    azureOpenAIModelGPT41: z.string().min(1),
    awsBedrockRegion: z.string().min(1),
    awsBedrockModelId: z.string().min(1),
    sessionS3Bucket: z.string().min(1),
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
    azureOpenAIApiKey: z.string().min(1),
    azureOpenAIApiVersion: z.string().min(1),
    cacheBucketName: z.string().min(1),
    cachePrefix: z.string().optional().default("text-correction-cache/"),
  }),

  basicAuthTableName: z.string().min(1),
});

export const registerDependencies = (
  container: DIContainer,
  apiConfigInput: z.input<typeof apiConfigSchema>,
) => {
  const config = apiConfigSchema.parse(apiConfigInput);

  const awsCreds = createCredentialChain(fromEnv(), fromIni(), fromInstanceMetadata());
  const {
    chatMessageRepository,
    chatSessionRepository,
    documentRepository,
    transactionAdapter,
    dynamodbDocClient,
    transactionManager,
    userRepository,
  } = registerDynamoDbDependencies(container, config);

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
      azureOpenAIApiKey: process.env.AZURE_OPENAI_API_KEY || "",
      azureOpenAIEndpoint: config.aiModule.azureOpenAIEndpoint,
      azureOpenAIAPIVersion: config.aiModule.azureOpenAIApiVersion,
      azureOpenAIModelGPT4O: config.aiModule.azureOpenAIModelGPT4O,
      azureOpenAIModelGPT4OMini: config.aiModule.azureOpenAIModelGPT4OMini,
      azureOpenAIModelGPT41: config.aiModule.azureOpenAIModelGPT41,
      awsBedrockRegion: config.aiModule.awsBedrockRegion,
      awsBedrockModelId: config.aiModule.awsBedrockModelId,
      sessionS3Bucket: config.aiModule.sessionS3Bucket,

      internalApiUrlBase: config.internalApiBaseUrl,
      s3EndpointUrl: config.s3EndpointUrl,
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

  const textCorrection = registerPort<TextCorrectionPort>()(AzureOpenAIMessageCorrection, [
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
    passwordCache: container.registerValue(
      new LRUCache<string, UserAuthInfo>({ max: 1500, ttl: 1000 * 60 * 15 }),
    ),
    passwordHasher: container.registerValue(argon2PasswordHasher),
    passwordPolicy: container.registerValue(minimum8CharsPasswordPolicy),
  });

  const tokens = {
    dynamodbDocClient,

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
    textCorrectionPort: textCorrection,

    ...basicAuthDeps,
  };

  return {
    deps: tokens,
    resolveAll: () => {
      return resolveAll(container, tokens);
    },
  };
};

export const createProdDependencies = async (options: {
  ssmParameterName: string;
  endpoint?: string;
}) => {
  const ssmClient = new SSMClient({ endpoint: options?.endpoint });
  const command = new GetParameterCommand({
    Name: options.ssmParameterName,
    WithDecryption: true,
  });
  const response = await ssmClient.send(command);
  if (!response.Parameter?.Value) {
    throw new Error(`Parameter ${options.ssmParameterName} not found or empty`);
  }
  const config = JSON.parse(response.Parameter?.Value);

  const diContainer = new DIContainer();
  const { deps, resolveAll } = registerDependencies(diContainer, config);

  return {
    diContainer,
    deps,
    resolveAll,
  };
};

export const createLocalEnvDependencies = async (
  config?: Partial<z.infer<typeof apiConfigSchema>>,
) => {
  if (!process.env.LOCALSTACK_HOST) {
    throw new Error("LOCALSTACK_HOST environment variable is not set");
  }
  if (!process.env.AZURE_OPENAI_API_KEY) {
    throw new Error("AZURE_OPENAI_API_KEY environment variable is not set");
  }

  const ddbConfig = await loadLocalEnvConfig(config);

  const parsedConfig = apiConfigSchema.parse({
    s3EndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    internalApiBaseUrl: "http://localhost:3000",

    aiModule: {
      baseUrl: "http://localhost:18000",
      azureOpenAIEndpoint: "https://oai-dev-toyota-kt-japan-east-002.openai.azure.com/",
      azureOpenAIApiVersion: "2024-10-21",
      azureOpenAIModelGPT4O: "gpt-4o-2024-11-20",
      azureOpenAIModelGPT4OMini: "gpt-4o-mini-2024-07-18",
      azureOpenAIModelGPT41: "gpt-4.1-2025-04-14",
      awsBedrockRegion: "us-east-1",
      awsBedrockModelId: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
      sessionS3Bucket: "toyota-kt-dev",
    },
    documentAnalysisQueue: {
      jobDefinition: "document-analysis-job-definition",
      jobQueue: "document-analysis-job-queue",
      bedrockModelId: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
      bedrockRegion: "us-east-1",
    },
    documentStorage: { bucketName: "toyota-kt-dev", prefix: "documents/" },
    textCorrection: {
      type: "azure-openai",
      azureOpenAIApiVersion: "2024-10-21",
      azureOpenAIModel: "gpt-4.1-2025-04-14",
      azureOpenAIApiKey: process.env.AZURE_OPENAI_API_KEY || "",
      azureOpenAIEndpoint: "https://oai-dev-toyota-kt-japan-east-002.openai.azure.com/",
      cacheBucketName: "toyota-kt-dev",
    },
    basicAuthTableName: "dev-basic-auth-info",
    ...ddbConfig,
    ...config,
  } satisfies z.input<typeof apiConfigSchema>);

  const diContainer = new DIContainer();
  const { deps, resolveAll } = registerDependencies(diContainer, parsedConfig);
  diContainer.override(deps.documentAnalysisQueue, {
    dependencies: {
      documentRepository: deps.documentRepository,
      transactionManager: deps.transactionManager,
    },
    factory: async (deps) => {
      return new LocalDocumentAnalysisQueue({
        updateAnalysisResultUsecese: bindPartial(updateAnalysisResult, deps),
        bedrockModelId: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
        bedrockRegion: "us-east-1",
        s3Endpoint: parsedConfig.s3EndpointUrl,
      });
    },
  });

  return {
    diContainer,
    deps,
    resolveAll,
    // for setup localstack resources
    config: {
      dynamodbTableNames: {
        basicAuthInfo: parsedConfig.basicAuthTableName,
        ...ddbConfig.dynamoDBTableNames,
      },
      s3Buckets: [
        parsedConfig.documentStorage.bucketName,
        parsedConfig.textCorrection.cacheBucketName,
      ],
      dynamodbEndpointUrl: ddbConfig.dynamoDBEndpointUrl,
      s3EndpointUrl: parsedConfig.s3EndpointUrl,
    },
  };
};
