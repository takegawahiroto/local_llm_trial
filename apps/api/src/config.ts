import { existsSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import dotenvExpand from "dotenv-expand";
import { z } from "zod";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  createCredentialChain,
  fromEnv,
  fromIni,
  fromInstanceMetadata,
} from "@aws-sdk/credential-providers";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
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

// 開発環境でのみ環境変数ファイルを読み込み
if (process.env.NODE_ENV !== "production") {
  const base = join(import.meta.dirname, "..");
  const envPaths = [join(base, ".env.local"), join(base, ".env.development")];

  for (const envPath of envPaths) {
    if (existsSync(envPath)) {
      const config = dotenv.config({ path: envPath });
      dotenvExpand.expand(config);
    }
  }
}

const s3Uri = (name: string) =>
  z
    .string()
    .refine((uri) => uri.startsWith("s3://"), {
      message: `${name} must start with 's3://'.`,
    })
    .transform((uri) => {
      const parts = uri.replace("s3://", "").split("/");
      return {
        bucketName: parts[0],
        prefix: parts.slice(1).join("/"),
      };
    })
    .refine((data) => data.bucketName && data.prefix, {
      message: `${name} must contain both bucket name and prefix.`,
    });

const databaseUrl = (name: string) =>
  z
    .string()
    .refine(
      (url) =>
        url.startsWith("postgres://") ||
        url.startsWith("pglite://") ||
        url.startsWith("dynamodb://"),
      {
        message: `${name} must start with 'postgres://' or 'pglite://'.`,
      },
    )
    .transform((url) => {
      if (url.startsWith("pglite://")) {
        return {
          type: "pglite",
          dataPath: url.replace("pglite://", ""),
        };
      } else if (url.startsWith("postgres://")) {
        return {
          type: "postgres",
          connectionString: url,
        };
      } else if (url.startsWith("dynamodb://")) {
        const parts = url.replace("dynamodb://", "").split("/");
        return {
          type: "dynamodb",
          region: parts[0],
          endpointUrl: parts[1] ? decodeURIComponent(parts[1]) : undefined,
        };
      }
      throw new Error(`${name} must be a valid database URL.`);
    });

const dynamodbTableNameSchema = z
  .object({
    chatSession: z.string().min(1),
    chatMessage: z.string().min(1),
    document: z.string().min(1),
    user: z.string().min(1),
    basicAuthInfo: z.string().min(1),
  })
  .optional();

const dynamodbTableNames = () =>
  z
    .string()
    .optional()
    .transform((value) => {
      if (!value) return undefined;
      return dynamodbTableNameSchema.parse(JSON.parse(value));
    });

const basicAuthConfig = z.union([
  z.literal("db").transform(() => ({ type: "db" as const })),
  z
    .array(
      z.object({
        username: z.string().min(1),
        password: z.string().min(1),
      }),
    )
    .transform((users) => ({
      type: "fixed" as const,
      users,
    })),
]);

export const envSchema = z
  .object({
    AZURE_SPEECH_API_KEY: z.string().min(1),
    AZURE_SPEECH_REGION: z.string().optional().default("japaneast"),

    AZURE_OPENAI_API_KEY: z.string().min(1),
    AZURE_OPENAI_ENDPOINT: z.string().url(),
    AZURE_OPENAI_API_VERSION: z.string().optional().default("2024-04-01-preview"),
    AZURE_OPENAI_TEXT_CORRECTION_MODEL: z.string().min(1),

    BASIC_AUTH: z.string().transform((value) => {
      return basicAuthConfig.parse(JSON.parse(value));
    }),

    S3_ENDPOINT_URL: z.string().optional(),

    TEXT_CORRECTION_CACHE_S3_URI: s3Uri("TEXT_CORRECTION_CACHE_S3_URI"),
    DOCUMENT_STORAGE_S3_URI: s3Uri("DOCUMENT_STORAGE_S3_URI"),

    DATABASE: databaseUrl("DATABASE_URL"),
    DYNAMODB_TABLE_NAMES: dynamodbTableNames(),

    ALGO_API_BASE_URL: z.string().url(),

    PORT: z.coerce.number().optional().default(3000),

    // Test environment configuration
    TEST_USER_SETUP: z.string().optional().default("false"),
  })
  .superRefine((data, ctx) => {
    if (data.DATABASE.type === "dynamodb" && !data.DYNAMODB_TABLE_NAMES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "DYNAMODB_TABLE_NAMES must be defined when using DynamoDB.",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
export const env = envSchema.parse(process.env);

console.log("Environment variables loaded:", { ...env });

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
    azureOpenAIModel: env.AZURE_OPENAI_TEXT_CORRECTION_MODEL,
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
    basicAuthType: env.BASIC_AUTH,
  });

  return useCases;
};
