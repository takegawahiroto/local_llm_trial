import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, TransactionHandle } from "@pkshatechnology/onion-shared";
import type { DynamoDBTransaction } from "./transaction";

/**
 * LocalStack用のDynamoDBクライアント設定
 */
export function createTestDynamoDBClient(): DynamoDBDocumentClient {
  const endpoint = process.env.AWS_ENDPOINT_URL || "http://localhost:4566";
  const region = process.env.AWS_DEFAULT_REGION || "us-east-1";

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

  return DynamoDBDocumentClient.from(client);
}

/**
 * テスト用のテーブル名を生成
 */
export function getTestTableName(baseName: string): string {
  // LocalStackではテーブル名をそのまま使用
  return baseName;
}

/**
 * テスト用のDynamoDBトランザクション設定
 */
export class TestDynamoDBTransaction implements DynamoDBTransaction {
  public readonly client: DynamoDBDocumentClient;
  public items: any[] = [];

  constructor(client?: DynamoDBDocumentClient) {
    this.client = client || createTestDynamoDBClient();
  }

  addItem(item: any): void {
    this.items.push(item);
  }

  getItems(): any[] {
    return [...this.items];
  }

  async commit(): Promise<void> {
    // テスト環境では実際のトランザクションは実行しない
    // 個別のPut/Delete操作として実行
    const { PutCommand, DeleteCommand } = await import("@aws-sdk/lib-dynamodb");

    for (const item of this.items) {
      if (item.Put) {
        await this.client.send(
          new PutCommand({
            TableName: item.Put.TableName,
            Item: item.Put.Item,
          }),
        );
      } else if (item.Delete) {
        await this.client.send(
          new DeleteCommand({
            TableName: item.Delete.TableName,
            Key: item.Delete.Key,
          }),
        );
      }
    }
    this.items = [];
  }

  async rollback(): Promise<void> {
    this.items = [];
  }
}

/**
 * テスト用のトランザクションアダプター
 */
export class TestTransactionAdapter implements TransactionAdapter<DynamoDBTransaction> {
  private client: DynamoDBDocumentClient;
  private txMap = new WeakMap<TransactionHandle, DynamoDBTransaction>();

  constructor(client?: DynamoDBDocumentClient) {
    this.client = client || createTestDynamoDBClient();
  }

  toHandle(tx: DynamoDBTransaction): TransactionHandle {
    const handle: TransactionHandle = { _brand: Symbol("TransactionHandle") };
    this.txMap.set(handle, tx);
    return handle;
  }

  toNative(handle: TransactionHandle): DynamoDBTransaction {
    const tx = this.txMap.get(handle);
    if (tx === undefined) {
      throw new Error("TransactionHandle does not exist or has expired");
    }
    return tx;
  }

  begin(): DynamoDBTransaction {
    return new TestDynamoDBTransaction(this.client);
  }
}
