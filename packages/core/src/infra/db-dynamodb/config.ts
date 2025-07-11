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
  type DependencyToken,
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

export const registerDynamoDbDependencies = (
  container: DIContainer,
  config: DependencyToken<DynamoDBConfig>,
) => {
  const ddbDocClient = container.register({
    key: "DynamoDBClient",
    dependencies: { config },
    factory: async (deps) => {
      const client = new DynamoDBClient({
        region: "ap-northeast-1",
        credentials: deps.config.dynamoDBEndpointUrl
          ? {
              accessKeyId: "test",
              secretAccessKey: "test",
            }
          : createCredentialChain(fromEnv(), fromIni(), fromInstanceMetadata()),
        endpoint: deps.config.dynamoDBEndpointUrl,
      });
      return DynamoDBDocumentClient.from(client, {
        marshallOptions: {
          removeUndefinedValues: true,
        },
      });
    },
  });

  const marker = Symbol("DynamoDBTransactionManager");

  const transactionManager = container.register({
    key: "DynamoDBTransactionManager",
    dependencies: { ddbDocClient },
    factory: async ({ ddbDocClient }) =>
      new AsyncLocalStorageTransactionManager(
        new TransactionalDynamoDB(ddbDocClient),
        marker,
      ) as TransactionManager,
  });

  const transactionAdapter = container.register({
    key: "DynamoDBTransactionAdapter",
    dependencies: { transactionManager },
    factory: async (deps) => {
      if (
        deps.transactionManager instanceof AsyncLocalStorageTransactionManager &&
        deps.transactionManager.marker === marker
      ) {
        return deps.transactionManager as TransactionAdapter<DynamoDBTransaction>;
      }
      throw new Error("Transaction manager is not valid.");
    },
  });

  const userRepository = container.register({
    key: "UserRepository",
    dependencies: { transactionAdapter, config },
    factory: async ({ transactionAdapter, config }) => {
      return new DynamoDBUserRepository(transactionAdapter, config.dynamoDBTableNames.user);
    },
  });
  const documentRepository = container.register({
    key: "DocumentRepository",
    dependencies: { transactionAdapter, config },
    factory: async (deps) => {
      return new DynamoDBDocumentRepository(
        deps.transactionAdapter,
        deps.config.dynamoDBTableNames.document,
      );
    },
  });
  const chatSessionRepository = container.register({
    key: "ChatSessionRepository",
    dependencies: { transactionAdapter, config },
    factory: async (deps) => {
      return new DynamoDBChatSessionRepository(
        deps.transactionAdapter,
        deps.config.dynamoDBTableNames.chatSession,
      );
    },
  });
  const chatMessageRepository = container.register({
    key: "ChatMessageRepository",
    dependencies: { transactionAdapter, config },
    factory: async (deps) => {
      return new DynamoDBChatMessageRepository(
        deps.transactionAdapter,
        deps.config.dynamoDBTableNames.chatMessage,
      );
    },
  });

  return {
    dynamodbDocClient: ddbDocClient,
    transactionManager,
    transactionAdapter,
    userRepository,
    documentRepository,
    chatSessionRepository,
    chatMessageRepository,
  };
};
