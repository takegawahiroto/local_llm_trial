import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { DIContainer } from "@repo/shared";
import type { DynamoDBTable } from "@repo/shared/infra/dynamodb";
import type { z } from "zod";
import { dynamodbConfig, registerDynamoDbDependencies } from "./config.js";
import { ChatMessageTable, ChatSessionTable, DocumentTable, UserTable } from "./schema.js";

/**
 * Creates a test DynamoDB client.
 */
export async function createTestDynamoDBClient(): Promise<DynamoDBDocumentClient> {
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: "ap-northeast-1",
      endpoint: `http://${process.env.LOCALSTACK_HOST}`,
      credentials: {
        accessKeyId: "test",
        secretAccessKey: "test",
      },
    }),
  );
}

/**
 * Creates a DynamoDB tables
 */
export async function setupTestDynamoDBTables(
  client: DynamoDBDocumentClient,
  tables: Record<string, DynamoDBTable>,
) {
  try {
    for (const [name, schema] of Object.entries(tables)) {
      schema.createTestTable(client, name);
    }
  } catch (error) {
    console.error("Error creating tables:", error);
    throw error;
  }

  const deleteTables = async () => {
    const { DeleteTableCommand } = await import("@aws-sdk/client-dynamodb");
    await Promise.all(
      Object.keys(tables).map((n) => client.send(new DeleteTableCommand({ TableName: n }))),
    );
  };
  return {
    deleteTables,
  };
}

/**
 * DynamoDB用のテスト環境をセットアップし、DIコンテナを返す
 */
export async function setupDynamoDBTestContainer() {
  const docClient = await createTestDynamoDBClient();

  const container = new DIContainer();
  const randomSuffix = Math.random().toString(36).substring(2, 15);
  const config = dynamodbConfig.parse({
    dynamoDBEndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    dynamoDBTableNames: {
      user: `test-user-${randomSuffix}`,
      document: `test-document-${randomSuffix}`,
      chatSession: `test-chat-session-${randomSuffix}`,
      chatMessage: `test-chat-message-${randomSuffix}`,
    },
  } as z.input<typeof dynamodbConfig>);
  const configToken = container.registerConst("DynamoDBConfig", config);

  const deps = registerDynamoDbDependencies(container, configToken);
  const deleteTableFns: (() => Promise<void>)[] = [];
  for (const [name, schema] of Object.entries({
    [config.dynamoDBTableNames.user]: UserTable,
    [config.dynamoDBTableNames.chatSession]: ChatSessionTable,
    [config.dynamoDBTableNames.chatMessage]: ChatMessageTable,
    [config.dynamoDBTableNames.document]: DocumentTable,
  })) {
    deleteTableFns.push(await schema.createTestTable(docClient, name));
  }
  const deleteTables = async () => {
    for (const fn of deleteTableFns) {
      await fn();
    }
  };

  return {
    container,
    deps,
    tableNames: config.dynamoDBTableNames,
    deleteTables,
  };
}
