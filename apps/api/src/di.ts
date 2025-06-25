import {
  createAIModulePorts,
  createAllUseCases,
  createDocumentAnalysisQueuePorts,
  createDocumentMetadataExtractorPorts,
  createDocumentStoragePorts,
  createDynamoDBTransactionManager,
  createRepositories,
  createTextCorrectionPorts,
} from "@repo/core";
import { env } from "./config.js";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  createCredentialChain,
  fromIni,
  fromInstanceMetadata,
  fromEnv,
} from "@aws-sdk/credential-providers";

export const createDependencies = async ({
  tableNames,
}: {
  tableNames?: typeof env.DYNAMODB_TABLE_NAMES;
}) => {
  if (!tableNames) {
    tableNames = env.DYNAMODB_TABLE_NAMES ?? {
      user: "users",
      document: "documents",
      chatSession: "chat_sessions",
      chatMessage: "chat_messages",
      basicAuthInfo: "basic_auth_info",
    };
  }
  if (env.DATABASE.type !== "dynamodb") {
    throw new Error("DynamoDB client is required for DynamoDB database type");
  }

  const docClient = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: env.DATABASE.region,
      endpoint: env.DATABASE.endpointUrl,
      credentials: createCredentialChain(fromEnv(), fromInstanceMetadata(), fromIni()),
    }),
  );

  // Create transaction manager and repositories
  const { transactionManager, transactionAdapter } =
    await createDynamoDBTransactionManager(docClient);
  const repositories = await createRepositories(transactionAdapter, tableNames);

  // Create ports
  const aiModulePorts = await createAIModulePorts();
  const textCorrectionPorts = await createTextCorrectionPorts();
  const documentAnalysisQueuePorts = await createDocumentAnalysisQueuePorts();
  const documentStoragePorts = await createDocumentStoragePorts();
  const documentMetadataExtractorPorts = await createDocumentMetadataExtractorPorts();

  const aiModulePort = await aiModulePorts.api({ baseUrl: env.ALGO_API_BASE_URL });
  const textCorrectionPort = await textCorrectionPorts.azureOpenAI({
    azureOpenAIApiKey: env.AZURE_OPENAI_API_KEY,
    azureOpenAIEndpoint: env.AZURE_OPENAI_ENDPOINT,
    azureOpenAIModel: env.AZURE_OPENAI_MAIN_MODEL,
    azureOpenAIApiVersion: env.AZURE_OPENAI_API_VERSION,

    bucketName: env.TEXT_CORRECTION_CACHE_S3_URI.bucketName,
    cachePrefix: env.TEXT_CORRECTION_CACHE_S3_URI.prefix,

    s3EndpointUrl: env.S3_ENDPOINT_URL,
  });
  const documentAnalysisQueue = await documentAnalysisQueuePorts.mock();
  const documentStorage = await documentStoragePorts.s3({
    bucketName: env.DOCUMENT_STORAGE_S3_URI.bucketName,
    prefix: env.DOCUMENT_STORAGE_S3_URI.prefix,
    endpointUrl: env.S3_ENDPOINT_URL,
  });
  const documentMetadataExtractor = await documentMetadataExtractorPorts.pdfjs();

  // Create all use cases
  const useCases = await createAllUseCases({
    transactionManager,
    repositories,
    ports: {
      aiModulePort,
      documentAnalysisQueue,
      documentMetadataExtractor,
      documentStorage,
      textCorrectionPort,
    },
    basicAuthConfig: { enableCache: true },
  });

  return useCases;
};
