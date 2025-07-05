import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { fromEnv } from "@aws-sdk/credential-provider-env";
import {
  createCredentialChain,
  fromIni,
  fromInstanceMetadata,
} from "@aws-sdk/credential-providers";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import {
  AsyncLocalStorageTransactionManager,
  type DIContainer,
  type TransactionAdapter,
  type TransactionManager,
} from "@repo/shared";
import { type DynamoDBTransaction, TransactionalDynamoDB } from "@repo/shared/infra/dynamodb";
import { z } from "zod";
import { DynamoDBChatMessageRepository } from "./chat-message.js";
import { DynamoDBChatSessionRepository } from "./chat-session.js";
import { DynamoDBDocumentRepository } from "./document.js";
import { DynamoDBUserRepository } from "./user.js";

export const dynamodbConfig = z.object({
  dynamoDBEndpointUrl: z.string().optional(),

  dynamoDBTableNames: z.object({
    chatSession: z.string(),
    chatMessage: z.string(),
    document: z.string(),
    user: z.string(),
  }),
});

export type DynamoDBConfig = z.infer<typeof dynamodbConfig>;

export const loadProdConfig = async (options: { ssmParameterName: string }) => {
  const { ssmParameterName } = options;

  const { SSMClient, GetParameterCommand } = await import("@aws-sdk/client-ssm");
  const ssmClient = new SSMClient({});

  const command = new GetParameterCommand({
    Name: ssmParameterName,
    WithDecryption: true,
  });

  const response = await ssmClient.send(command);
  if (!response.Parameter || !response.Parameter.Value) {
    throw new Error(`SSM parameter ${ssmParameterName} not found or empty.`);
  }

  return dynamodbConfig.parse(JSON.parse(response.Parameter.Value));
};

export const loadLocalEnvConfig = async (config?: Partial<z.infer<typeof dynamodbConfig>>) => {
  if (!process.env.LOCALSTACK_HOST) {
    throw new Error("LOCALSTACK_HOST environment variable is not set.");
  }

  const parsedConfig = dynamodbConfig.parse({
    dynamoDBEndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    dynamoDBTableNames: {
      chatSession: "dev-chat_session",
      chatMessage: "dev-chat_message",
      document: "dev-document",
      user: "dev-user",
    },
    ...config,
  });

  return parsedConfig;
};

export const registerDynamoDbDependencies = (
  container: DIContainer,
  configInput: DynamoDBConfig,
) => {
  const config = dynamodbConfig.parse(configInput);

  // LocalStackの場合は固定のテストクレデンシャルを使用
  const isLocalStack = config.dynamoDBEndpointUrl?.includes('localhost') || config.dynamoDBEndpointUrl?.includes('localstack');
  const awsCreds = isLocalStack 
    ? { accessKeyId: "test", secretAccessKey: "test" }
    : createCredentialChain(fromEnv(), fromIni(), fromInstanceMetadata());
  
  const ddb = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: "ap-northeast-1",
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

  return {
    dynamodbDocClient,

    transactionManager,
    transactionAdapter,
    userRepository,
    documentRepository,
    chatSessionRepository,
    chatMessageRepository,
  };
};
