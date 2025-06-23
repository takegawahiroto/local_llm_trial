import type {
  CreateTableCommandInput,
  DeleteRequest,
  DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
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

/**
 * テスト用のテーブル名を生成
 */
export function getTestTableName(baseName: string): string {
  // LocalStackではテーブル名をそのまま使用
  return baseName;
}

/**
 * DynamoDBテーブルを作成する関数
 */
export async function createTable(
  client: DynamoDBClient,
  tableName: string,
  pkName: string,
  skName: string,
  gsiConfig?: {
    indexName: string;
    pkName: string;
    skName?: string;
  },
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

    const attributeDefinitions: CreateTableCommandInput["AttributeDefinitions"] = [
      {
        AttributeName: pkName,
        AttributeType: "S",
      },
      {
        AttributeName: skName,
        AttributeType: "S",
      },
    ];

    const keySchema: NonNullable<CreateTableCommandInput["KeySchema"]> = [
      {
        AttributeName: pkName,
        KeyType: "HASH",
      },
      {
        AttributeName: skName,
        KeyType: "RANGE",
      },
    ];

    let globalSecondaryIndexes: CreateTableCommandInput["GlobalSecondaryIndexes"] = undefined;

    // GSIの設定がある場合
    if (gsiConfig) {
      // GSI用の属性定義を追加（重複を避ける）
      if (!attributeDefinitions.find((attr) => attr.AttributeName === gsiConfig.pkName)) {
        attributeDefinitions.push({
          AttributeName: gsiConfig.pkName,
          AttributeType: "S",
        });
      }

      if (
        gsiConfig.skName &&
        !attributeDefinitions.find((attr) => attr.AttributeName === gsiConfig.skName)
      ) {
        attributeDefinitions.push({
          AttributeName: gsiConfig.skName,
          AttributeType: "S",
        });
      }

      const gsiKeySchema: NonNullable<
        CreateTableCommandInput["GlobalSecondaryIndexes"]
      >[0]["KeySchema"] = [
        {
          AttributeName: gsiConfig.pkName,
          KeyType: "HASH",
        },
      ];

      if (gsiConfig.skName) {
        gsiKeySchema.push({
          AttributeName: gsiConfig.skName,
          KeyType: "RANGE",
        });
      }

      globalSecondaryIndexes = [
        {
          IndexName: gsiConfig.indexName,
          KeySchema: gsiKeySchema,
          Projection: {
            ProjectionType: "ALL",
          },
          ProvisionedThroughput: {
            ReadCapacityUnits: 5,
            WriteCapacityUnits: 5,
          },
        },
      ];
    }

    await client.send(
      new CreateTableCommand({
        TableName: tableName,
        KeySchema: keySchema,
        AttributeDefinitions: attributeDefinitions,
        BillingMode: gsiConfig ? "PROVISIONED" : "PAY_PER_REQUEST",
        ...(gsiConfig && {
          ProvisionedThroughput: {
            ReadCapacityUnits: 5,
            WriteCapacityUnits: 5,
          },
        }),
        ...(globalSecondaryIndexes && { GlobalSecondaryIndexes: globalSecondaryIndexes }),
      }),
    );

    console.log(`✅ Table ${tableName} created successfully`);
  } catch (error) {
    console.error(`❌ Failed to create table ${tableName}:`, error);
    throw error;
  }
}

/**
 * Basic Auth用のDynamoDBテーブルを作成する関数
 */
export async function createAllBasicAuthTables(): Promise<void> {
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
    // LocalStackではSSLを無效にする
    ...(endpoint.includes("localhost") && {
      forcePathStyle: true,
      tls: false,
    }),
  });

  console.log("Setting up Basic Auth DynamoDB tables for testing...");

  // Create Basic Auth Users table
  // PK: username (実際のusername), SK: "USER" (固定値)
  await createTable(client, "basic-auth-users", "PK", "SK");

  console.log("🎉 All Basic Auth DynamoDB tables created successfully!");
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
        const key: Record<string, any> = {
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
