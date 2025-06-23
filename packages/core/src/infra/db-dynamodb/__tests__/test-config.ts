import type { CreateTableInput, DeleteRequest, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { AsyncLocalStorageTransactionManager } from "@repo/shared";
import { type DynamoDBTransaction, TransactionalDynamoDB } from "@repo/shared/transaction/dynamodb";

export const createDynamoDBTxManager = async () => {
  const endpoint = process.env.AWS_ENDPOINT_URL || "http://localhost:4566";
  const region = process.env.AWS_DEFAULT_REGION || "us-east-1";

  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  const client = new DynamoDBClient({
    endpoint,
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
    },
    // LocalStackではSSLを無効にする
    ...(endpoint.includes("localhost") && {
      forcePathStyle: true,
      tls: false,
    }),
  });

  const docClient = DynamoDBDocumentClient.from(client);
  const db = new TransactionalDynamoDB(docClient);
  const txManager = new AsyncLocalStorageTransactionManager<DynamoDBTransaction>(db);
  return {
    txManager,
    docClient,
  };
};

export const testTableNames = {
  users: "dev-users",
  documents: "dev-documents",
  chatSessions: "dev-chat-sessions",
  chatMessages: "dev-chat-messages",
};

/**
 * テスト用のテーブル名を生成
 */
export function getTestTableName(baseName: keyof typeof testTableNames): string {
  const name = testTableNames[baseName as keyof typeof testTableNames];
  if (!name) {
    throw new Error(`Invalid table name: ${baseName}`);
  }
  return name;
}

/**
 * DynamoDBテーブルを作成する関数
 */
export async function createTable(
  client: DynamoDBClient,
  tableName: string,
  pkName: string,
  skName: string,
  gsiConfigs?: Array<{
    indexName: string;
    pkName: string;
    skName?: string;
  }>,
): Promise<void> {
  try {
    const { CreateTableCommand, DescribeTableCommand } = await import("@aws-sdk/client-dynamodb");

    // テーブルが既に存在するかチェック
    try {
      await client.send(
        new DescribeTableCommand({
          TableName: tableName,
        }),
      );
      console.log(`!  Table ${tableName} already exists, skipping creation`);
      return;
    } catch (_error) {
      // テーブルが存在しない場合は作成処理を続行
    }

    // 基本的な属性定義
    const attributeDefinitions: CreateTableInput["AttributeDefinitions"] = [
      {
        AttributeName: pkName,
        AttributeType: "S",
      },
      {
        AttributeName: skName,
        AttributeType: "S",
      },
    ];

    // GSI設定がある場合は属性を追加
    const globalSecondaryIndexes: CreateTableInput["GlobalSecondaryIndexes"] = [];
    if (gsiConfigs) {
      for (const gsi of gsiConfigs) {
        // GSI用の属性をattributeDefinitionsに追加（重複を避ける）
        if (!attributeDefinitions?.find((attr) => attr.AttributeName === gsi.pkName)) {
          attributeDefinitions?.push({
            AttributeName: gsi.pkName,
            AttributeType: "S",
          });
        }
        if (
          gsi.skName &&
          !attributeDefinitions?.find((attr) => attr.AttributeName === gsi.skName)
        ) {
          attributeDefinitions?.push({
            AttributeName: gsi.skName,
            AttributeType: "S",
          });
        }

        // GSI設定を追加
        const keySchema: CreateTableInput["KeySchema"] = [
          {
            AttributeName: gsi.pkName,
            KeyType: "HASH",
          },
        ];
        if (gsi.skName) {
          keySchema?.push({
            AttributeName: gsi.skName,
            KeyType: "RANGE",
          });
        }

        globalSecondaryIndexes?.push({
          IndexName: gsi.indexName,
          KeySchema: keySchema,
          Projection: {
            ProjectionType: "ALL",
          },
        });
      }
    }

    const createTableInput: CreateTableInput = {
      TableName: tableName,
      KeySchema: [
        {
          AttributeName: pkName,
          KeyType: "HASH",
        },
        {
          AttributeName: skName,
          KeyType: "RANGE",
        },
      ],
      AttributeDefinitions: attributeDefinitions,
      BillingMode: "PAY_PER_REQUEST",
      ...(globalSecondaryIndexes &&
        globalSecondaryIndexes.length > 0 && {
          GlobalSecondaryIndexes: globalSecondaryIndexes,
        }),
    };

    await client.send(new CreateTableCommand(createTableInput));

    console.log(`✅ Table ${tableName} created successfully`);
  } catch (error) {
    console.error(`❌ Failed to create table ${tableName}:`, error);
    throw error;
  }
}

/**
 * 全てのDynamoDBテーブルを作成する関数
 */
export async function createAllTables(): Promise<void> {
  const endpoint = process.env.AWS_ENDPOINT_URL || "http://localhost:4566";
  const region = process.env.AWS_DEFAULT_REGION || "us-east-1";

  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const client = new DynamoDBClient({
    endpoint,
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
    },
    // LocalStackではSSLを無効にする
    ...(endpoint.includes("localhost") && {
      forcePathStyle: true,
      tls: false,
    }),
  });

  console.log("Setting up DynamoDB tables for testing...");

  // Create Users table
  // PK: userId, SK: userId
  await createTable(client, testTableNames["users"], "userId", "SK");

  // Create Documents table (最適化版)
  // PK: id, SK: id (将来拡張用)
  // GSI: OwnerDocumentsIndex (PK: ownerId, SK: uploadedAt)
  await createTable(client, testTableNames["documents"], "id", "SK", [
    {
      indexName: "OwnerDocumentsIndex",
      pkName: "ownerId",
      skName: "uploadedAt",
    },
  ]);

  // Create Chat Sessions table (最適化版)
  // PK: id, SK: id (将来拡張用)
  // GSI1: UserSessionsIndex (PK: userId, SK: lastUpdatedAt)
  // GSI2: UserDocumentSessionsIndex (PK: userId#documentId, SK: lastUpdatedAt)
  await createTable(client, testTableNames["chatSessions"], "id", "SK", [
    {
      indexName: "UserSessionsIndex",
      pkName: "userId",
      skName: "lastUpdatedAt",
    },
    {
      indexName: "UserDocumentSessionsIndex",
      pkName: "userId#documentId",
      skName: "lastUpdatedAt",
    },
  ]);

  // Create Chat Messages table
  // PK: sessionId, SK: createdAt#id
  await createTable(client, testTableNames["chatMessages"], "sessionId", "SK");

  console.log("🎉 All DynamoDB tables created successfully!");
}

/**
 * テスト用のテーブルクリア関数
 */
export async function clearTable(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  keySchema: { hashKey: string; sortKey?: string },
): Promise<void> {
  try {
    const { ScanCommand, BatchWriteCommand } = await import("@aws-sdk/lib-dynamodb");

    const response = await docClient.send(
      new ScanCommand({
        TableName: tableName,
      }),
    );

    if (response.Items && response.Items.length > 0) {
      const deleteRequests = response.Items.map((item) => {
        const key: Record<string, unknown> = {
          [keySchema.hashKey]: item[keySchema.hashKey],
        };
        if (keySchema.sortKey) {
          key[keySchema.sortKey] = item[keySchema.sortKey];
        }
        return {
          DeleteRequest: {
            Key: key,
          },
        };
      });

      // 25件ずつバッチ削除
      for (let i = 0; i < deleteRequests.length; i += 25) {
        const batch = deleteRequests.slice(i, i + 25);
        await docClient.send(
          new BatchWriteCommand({
            RequestItems: {
              [tableName]: batch,
            },
          }),
        );
      }
    }
  } catch (error) {
    console.warn("テーブルクリアに失敗しました:", error);
  }
}
