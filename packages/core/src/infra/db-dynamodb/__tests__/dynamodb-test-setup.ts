import { type CreateTableCommandInput, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { basicAuthInfoTable } from "@repo/basic-auth/infra/db-dynamodb";
import { DIContainer } from "@repo/shared";
import type { DynamoDBTable } from "@repo/shared/infra/dynamodb";
import { testConfig } from "../../../config.js";
import { registerCoreDependencies } from "../../../deps.js";
import * as schema from "../schema.js";

/**
 * テーブル名の型定義
 */
export interface TableNames {
  user: string;
  document: string;
  chatSession: string;
  chatMessage: string;
  basicAuthInfo: string;
}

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
  tableNames: TableNames,
) {
  try {
    await createTable(client, tableNames.user, schema.UserTable);
    await createTable(client, tableNames.document, schema.DocumentTable);
    await createTable(client, tableNames.chatSession, schema.ChatSessionTable);
    await createTable(client, tableNames.chatMessage, schema.ChatMessageTable);
    await createTable(client, tableNames.basicAuthInfo, basicAuthInfoTable);
  } catch (error) {
    console.error("Error creating tables:", error);
    throw error;
  }

  const deleteTables = async () => {
    const { DeleteTableCommand } = await import("@aws-sdk/client-dynamodb");
    await Promise.all([
      client.send(new DeleteTableCommand({ TableName: tableNames.user })),
      client.send(new DeleteTableCommand({ TableName: tableNames.document })),
      client.send(new DeleteTableCommand({ TableName: tableNames.chatSession })),
      client.send(new DeleteTableCommand({ TableName: tableNames.chatMessage })),
      client.send(new DeleteTableCommand({ TableName: tableNames.basicAuthInfo })),
    ]);
  };
  return {
    tableNames,
    deleteTables,
  };
}

/**
 * DynamoDBテーブルを作成
 */
async function createTable(
  client: DynamoDBClient,
  tableName: string,
  tableDef: DynamoDBTable,
): Promise<void> {
  const { CreateTableCommand, DescribeTableCommand } = await import("@aws-sdk/client-dynamodb");

  try {
    await client.send(new DescribeTableCommand({ TableName: tableName }));
    return; // テーブルが既に存在
  } catch {
    // テーブルが存在しない場合は作成処理を続行
  }

  const createTableInput: CreateTableCommandInput = {
    TableName: tableName,
    BillingMode: "PAY_PER_REQUEST",
    ...tableDef.input,
  };

  // GlobalSecondaryIndexesが空配列の場合は削除
  if (
    createTableInput.GlobalSecondaryIndexes &&
    createTableInput.GlobalSecondaryIndexes.length === 0
  ) {
    delete createTableInput.GlobalSecondaryIndexes;
  }

  await client.send(new CreateTableCommand(createTableInput));
}

/**
 * DynamoDB用のテスト環境をセットアップし、DIコンテナを返す
 */
export async function setupDynamoDBTestContainer() {
  const docClient = await createTestDynamoDBClient();

  const container = new DIContainer();
  const config = await testConfig();
  const deps = registerCoreDependencies(container, config);
  const { tableNames: finalTableNames, deleteTables } = await setupTestDynamoDBTables(
    docClient,
    config.dynamoDBTableNames,
  );

  return {
    container,
    deps,
    tableNames: finalTableNames,
    deleteTables,
  };
}
