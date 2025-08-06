import type {
  CreateTableCommandInput,
  DynamoDBClient,
  ScalarAttributeType,
} from "@aws-sdk/client-dynamodb";
import type { DynamoDBDocumentClient, TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import {
  AsyncLocalStorageTransactionManager,
  type TransactionAdapter,
  type TransactionalDatabase,
  type TransactionManager,
} from "../transaction.js";

/** DynamoDBテーブル作成に必要な部分的な入力型 */
export type PartialCreateTableCommandInput = Pick<
  CreateTableCommandInput,
  "KeySchema" | "AttributeDefinitions" | "LocalSecondaryIndexes" | "GlobalSecondaryIndexes"
>;

/** DynamoDBテーブル定義型 */
export type DynamoDBTable = {
  PK: {
    name: string;
    type: keyof typeof ScalarAttributeType;
  };
  SK?: {
    name: string;
    type: keyof typeof ScalarAttributeType;
  };
  localSecondaryIndexes?: string[];
  globalSecondaryIndexes?: string[];
  input: PartialCreateTableCommandInput;
  createTestTable: (ddbClient: DynamoDBClient, tableName: string) => Promise<() => Promise<void>>;
};
/** ソートキーを持つDynamoDBテーブル定義型 */
export type DynamoDBTableWithSK = {
  PK: DynamoDBTable["PK"];
  SK: NonNullable<DynamoDBTable["SK"]>;
  localSecondaryIndexes: DynamoDBTable["localSecondaryIndexes"];
  globalSecondaryIndexes: DynamoDBTable["globalSecondaryIndexes"];
  input: DynamoDBTable["input"];
  createTestTable: DynamoDBTable["createTestTable"];
};

/** 
ソートキーを持つDynamoDBテーブル定義を作成します。

@param input - テーブル作成の部分的な入力
@returns ソートキーを持つテーブル定義
@throws {Error} ソートキーが定義されていない場合
 */
export const defineDynamoDBTableWithSK = (
  input: PartialCreateTableCommandInput,
): DynamoDBTableWithSK => {
  const table = defineDynamoDBTable(input);
  if (!table.SK) {
    throw new Error("Sort key (SK) is required in DynamoDB table definition");
  }
  return table as DynamoDBTableWithSK;
};

/** 
DynamoDBテーブル定義を作成します。

@param input - テーブル作成の部分的な入力
@returns テーブル定義
@throws {Error} 必須の属性定義やキーが不足している場合
 */
export const defineDynamoDBTable = (input: PartialCreateTableCommandInput): DynamoDBTable => {
  const { KeySchema, AttributeDefinitions } = input;
  const PK = KeySchema?.find((key) => key.KeyType === "HASH")?.AttributeName;
  const SK = KeySchema?.find((key) => key.KeyType === "RANGE")?.AttributeName;

  // check attribute definitions
  if (!AttributeDefinitions || AttributeDefinitions.length === 0) {
    throw new Error("Attribute definitions are required in DynamoDB table definition");
  }
  if (!PK || !AttributeDefinitions.find((attr) => attr.AttributeName === PK)) {
    throw new Error(`Primary key (PK) "${PK}" must be defined in AttributeDefinitions`);
  }
  if (SK && !AttributeDefinitions.find((attr) => attr.AttributeName === SK)) {
    throw new Error(`Sort key (SK) "${SK}" must be defined in AttributeDefinitions if used`);
  }

  if (!PK) {
    throw new Error("Primary key (PK) is required in DynamoDB table definition");
  }

  const localSecondaryIndexes: string[] = [];
  if (input.LocalSecondaryIndexes) {
    for (const index of input.LocalSecondaryIndexes) {
      if (index.IndexName && index.KeySchema) {
        localSecondaryIndexes.push(index.IndexName);
      }
    }
  }
  const globalSecondaryIndexes: string[] = [];
  if (input.GlobalSecondaryIndexes) {
    for (const index of input.GlobalSecondaryIndexes) {
      if (index.IndexName) {
        globalSecondaryIndexes.push(index.IndexName);
      }
    }
  }

  return {
    PK: {
      name: PK,
      type: AttributeDefinitions.find((attr) => attr.AttributeName === PK)
        ?.AttributeType as keyof typeof ScalarAttributeType,
    },
    SK: SK
      ? {
          name: SK,
          type: AttributeDefinitions.find((attr) => attr.AttributeName === SK)
            ?.AttributeType as keyof typeof ScalarAttributeType,
        }
      : undefined,
    localSecondaryIndexes: localSecondaryIndexes.length > 0 ? localSecondaryIndexes : undefined,
    globalSecondaryIndexes: globalSecondaryIndexes.length > 0 ? globalSecondaryIndexes : undefined,
    input,
    createTestTable: async (ddbClient: DynamoDBClient, name: string) => {
      const { CreateTableCommand, DescribeTableCommand } = await import("@aws-sdk/client-dynamodb");

      const deleteTable = async () => {
        const { DeleteTableCommand } = await import("@aws-sdk/client-dynamodb");
        try {
          await ddbClient.send(new DeleteTableCommand({ TableName: name }));
        } catch (error) {
          console.error(`Failed to delete table ${name}:`, error);
        }
      };

      try {
        await ddbClient.send(new DescribeTableCommand({ TableName: name }));
        return deleteTable;
      } catch {}

      const createTableInput: CreateTableCommandInput = {
        TableName: name,
        BillingMode: "PAY_PER_REQUEST",
        ...input,
      };
      await ddbClient.send(new CreateTableCommand(createTableInput));
      return deleteTable;
    },
  };
};

/** DynamoDBトランザクション対応データベース実装 */
export class TransactionalDynamoDB implements TransactionalDatabase<DynamoDBTransaction> {
  constructor(private readonly client: DynamoDBDocumentClient) {}

  async transaction<T>(fn: (tx: DynamoDBTransaction) => Promise<T>): Promise<T> {
    const transaction = new DynamoDBTransactionImpl(this.client);
    try {
      const result = await fn(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
}

/** DynamoDBトランザクションインターフェース */
export interface DynamoDBTransaction {
  client: DynamoDBDocumentClient;
  addItem: (item: TransactionItem) => void;
  items: TransactionItem[];
}

/** DynamoDBトランザクションアイテム型 */
export type TransactionItem = NonNullable<TransactWriteCommandInput["TransactItems"]>[0];

/** DynamoDBトランザクション実装 */
class DynamoDBTransactionImpl implements DynamoDBTransaction {
  public items: TransactionItem[] = [];
  private committed = false;
  private rolledBack = false;

  constructor(public readonly client: DynamoDBDocumentClient) {}

  addItem(item: TransactionItem): void {
    if (this.items.length >= 25) {
      throw new Error("DynamoDB transaction can only contain up to 25 items");
    }

    if (this.committed || this.rolledBack) {
      throw new Error("Transaction already completed");
    }
    this.items.push(item);
  }

  async commit(): Promise<void> {
    const { TransactWriteCommand } = await import("@aws-sdk/lib-dynamodb");
    if (this.committed || this.rolledBack) {
      throw new Error("Transaction already completed");
    }

    if (this.items.length === 0) {
      this.committed = true;
      return;
    }

    try {
      // DynamoDBのトランザクション書き込みは25個まで
      if (this.items.length > 25) {
        throw new Error("DynamoDB transaction can only contain up to 25 items");
      }

      const params: TransactWriteCommandInput = {
        TransactItems: this.items,
      };

      await this.client.send(new TransactWriteCommand(params));
      this.committed = true;
    } catch (error) {
      this.rolledBack = true;
      throw new Error("Failed to commit DynamoDB transaction", { cause: error });
    }
  }

  async rollback(): Promise<void> {
    if (this.committed || this.rolledBack) {
      return;
    }
    this.rolledBack = true;
    this.items = [];
  }
}

/** 
DynamoDB用のトランザクションマネージャーとアダプターを作成します。

@param config - DynamoDBクライアント設定
@param config.endpoint - オプションのエンドポイントURL（LocalStackなどのローカル使用時）
@returns トランザクションマネージャー、アダプター、DocumentClientのオブジェクト
 */
export const createDynamodbTransaction = async (config: { endpoint?: string }) => {
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  const client = new DynamoDBClient({
    endpoint: config.endpoint,
    // LocalStackではSSLを無効にする
    ...(config.endpoint && {
      forcePathStyle: true,
      tls: false,
    }),
  });

  const docClient = DynamoDBDocumentClient.from(client);
  const db = new TransactionalDynamoDB(docClient);
  const txManager = new AsyncLocalStorageTransactionManager<DynamoDBTransaction>(db);
  return {
    transactionManager: txManager as TransactionManager,
    transactionAdapter: txManager as TransactionAdapter<DynamoDBTransaction>,
    docClient,
  };
};
