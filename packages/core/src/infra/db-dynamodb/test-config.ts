import type { DeleteRequest } from "@aws-sdk/client-dynamodb";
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
        const key: Record<string, DeleteRequest> = {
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
