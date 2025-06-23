import type {
  DynamoDBClient,
  CreateTableCommandInput,
  AttributeDefinition,
  KeySchemaElement,
  GlobalSecondaryIndex,
} from "@aws-sdk/client-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { AsyncLocalStorageTransactionManager } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import { onTestFinished } from "vitest";
import { DynamoDBDocumentRepository } from "../document-repository.js";
import { DynamoDBChatSessionRepository } from "../chat-session-repository.js";
import { DynamoDBChatMessageRepository } from "../chat-message-repository.js";
import { DynamoDBUserRepository } from "../user-repository.js";

/**
 * DynamoDBテスト環境の型定義
 */
export interface DynamoDBTestEnvironment {
  txManager: AsyncLocalStorageTransactionManager<DynamoDBTransaction>;
  docClient: DynamoDBDocumentClient;
  tableNames: {
    user: string;
    document: string;
    chatSession: string;
    chatMessage: string;
    basicAuthInfo: string;
  };
}

/**
 * 統一されたDynamoDBテストセットアップ
 * 全てのテストタイプ（リポジトリ、ユースケース、アプリケーション）に対応
 */
export class DynamoDBTestSetup {
  private static testCounter = 0;

  /**
   * リポジトリテスト用のセットアップ（最軽量）
   * - テーブル作成
   - リポジトリインスタンス作成
   - クリーンアップ設定
   */
  static async forRepository() {
    const env = await this.createEnvironment();

    return {
      ...env,
      repositories: {
        document: new DynamoDBDocumentRepository(env.txManager, env.tableNames.document),
        chatSession: new DynamoDBChatSessionRepository(env.txManager, env.tableNames.chatSession),
        chatMessage: new DynamoDBChatMessageRepository(env.txManager, env.tableNames.chatMessage),
        user: new DynamoDBUserRepository(env.txManager, env.tableNames.user),
      },
      clearTables: () => this.clearAllTables(env),
    };
  }

  /**
   * 完全なテスト環境を作成
   */
  private static async createEnvironment(): Promise<DynamoDBTestEnvironment> {
    const testId = `test-${++this.testCounter}-${Math.random().toString(36).substring(2, 8)}`;

    const { client, docClient, txManager } = await this.createClients();
    const tableNames = this.generateTableNames(testId);

    await this.createAllTables(client, tableNames);
    this.setupCleanup(client, tableNames);

    return { txManager, docClient, tableNames };
  }

  /**
   * DynamoDBクライアントとトランザクションマネージャーを作成
   */
  private static async createClients() {
    const endpoint = process.env.AWS_ENDPOINT_URL || "http://localhost:4566";
    const region = process.env.AWS_DEFAULT_REGION || "us-east-1";

    const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
    const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
    const { AsyncLocalStorageTransactionManager } = await import("@repo/shared");
    const { TransactionalDynamoDB } = await import("@repo/shared/transaction/dynamodb");

    const client = new DynamoDBClient({
      endpoint,
      region,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
      },
      ...(endpoint.includes("localhost") && {
        forcePathStyle: true,
        tls: false,
      }),
    });

    const docClient = DynamoDBDocumentClient.from(client);
    const db = new TransactionalDynamoDB(docClient);
    const txManager = new AsyncLocalStorageTransactionManager<DynamoDBTransaction>(db);

    return { client, docClient, txManager };
  }

  /**
   * ユニークなテーブル名を生成
   */
  private static generateTableNames(testId: string) {
    return {
      user: `dev-users-${testId}`,
      document: `dev-documents-${testId}`,
      chatSession: `dev-chat-sessions-${testId}`,
      chatMessage: `dev-chat-messages-${testId}`,
      basicAuthInfo: `dev-basic-auth-info-${testId}`,
    };
  }

  /**
   * 全テーブルを作成
   */
  private static async createAllTables(
    client: DynamoDBClient,
    tableNames: ReturnType<typeof this.generateTableNames>,
  ) {
    await this.createTable(client, tableNames.user, "userId", "SK");

    await this.createTable(client, tableNames.document, "id", "SK", [
      {
        indexName: "OwnerDocumentsIndex",
        pkName: "ownerId",
        skName: "uploadedAt",
      },
    ]);

    await this.createTable(client, tableNames.chatSession, "id", "SK", [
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

    await this.createTable(client, tableNames.chatMessage, "sessionId", "SK");
  }

  /**
   * DynamoDBテーブルを作成
   */
  private static async createTable(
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
    const { CreateTableCommand, DescribeTableCommand } = await import("@aws-sdk/client-dynamodb");

    try {
      await client.send(new DescribeTableCommand({ TableName: tableName }));
      return; // テーブルが既に存在
    } catch {
      // テーブルが存在しない場合は作成処理を続行
    }

    const attributeDefinitions: AttributeDefinition[] = [
      { AttributeName: pkName, AttributeType: "S" },
      { AttributeName: skName, AttributeType: "S" },
    ];

    const globalSecondaryIndexes: GlobalSecondaryIndex[] = [];
    if (gsiConfigs) {
      for (const gsi of gsiConfigs) {
        if (!attributeDefinitions.find((attr) => attr.AttributeName === gsi.pkName)) {
          attributeDefinitions.push({ AttributeName: gsi.pkName, AttributeType: "S" });
        }
        if (gsi.skName && !attributeDefinitions.find((attr) => attr.AttributeName === gsi.skName)) {
          attributeDefinitions.push({ AttributeName: gsi.skName, AttributeType: "S" });
        }

        const keySchema: KeySchemaElement[] = [{ AttributeName: gsi.pkName, KeyType: "HASH" }];
        if (gsi.skName) {
          keySchema.push({ AttributeName: gsi.skName, KeyType: "RANGE" });
        }

        globalSecondaryIndexes.push({
          IndexName: gsi.indexName,
          KeySchema: keySchema,
          Projection: { ProjectionType: "ALL" as const },
        });
      }
    }

    const createTableInput: CreateTableCommandInput = {
      TableName: tableName,
      KeySchema: [
        { AttributeName: pkName, KeyType: "HASH" },
        { AttributeName: skName, KeyType: "RANGE" },
      ],
      AttributeDefinitions: attributeDefinitions,
      BillingMode: "PAY_PER_REQUEST",
      ...(globalSecondaryIndexes.length > 0 && {
        GlobalSecondaryIndexes: globalSecondaryIndexes,
      }),
    };

    await client.send(new CreateTableCommand(createTableInput));
  }

  /**
   * テスト終了時のクリーンアップを設定
   */
  private static setupCleanup(
    client: DynamoDBClient,
    tableNames: ReturnType<typeof this.generateTableNames>,
  ) {
    onTestFinished(async () => {
      try {
        const { DeleteTableCommand } = await import("@aws-sdk/client-dynamodb");
        await Promise.all([
          client.send(new DeleteTableCommand({ TableName: tableNames.user })),
          client.send(new DeleteTableCommand({ TableName: tableNames.document })),
          client.send(new DeleteTableCommand({ TableName: tableNames.chatSession })),
          client.send(new DeleteTableCommand({ TableName: tableNames.chatMessage })),
        ]);
      } catch (error) {
        console.warn("Failed to cleanup test tables:", error);
      }
    });
  }

  /**
   * 全テーブルのデータをクリア
   */
  private static async clearAllTables(
    env: Pick<DynamoDBTestEnvironment, "docClient" | "tableNames">,
  ) {
    await Promise.all([
      this.clearTable(env.docClient, env.tableNames.document, { hashKey: "id", sortKey: "SK" }),
      this.clearTable(env.docClient, env.tableNames.chatSession, { hashKey: "id", sortKey: "SK" }),
      this.clearTable(env.docClient, env.tableNames.chatMessage, {
        hashKey: "sessionId",
        sortKey: "SK",
      }),
      this.clearTable(env.docClient, env.tableNames.user, { hashKey: "userId", sortKey: "SK" }),
    ]);
  }

  /**
   * テーブルクリア用ヘルパー
   */
  private static async clearTable(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    keySchema: { hashKey: string; sortKey?: string },
  ): Promise<void> {
    try {
      const { ScanCommand, BatchWriteCommand } = await import("@aws-sdk/lib-dynamodb");

      const response = await docClient.send(new ScanCommand({ TableName: tableName }));

      if (response.Items && response.Items.length > 0) {
        const deleteRequests = response.Items.map((item) => {
          const key: Record<string, unknown> = {
            [keySchema.hashKey]: item[keySchema.hashKey],
          };
          if (keySchema.sortKey) {
            key[keySchema.sortKey] = item[keySchema.sortKey];
          }
          return { DeleteRequest: { Key: key } };
        });

        for (let i = 0; i < deleteRequests.length; i += 25) {
          const batch = deleteRequests.slice(i, i + 25);
          await docClient.send(
            new BatchWriteCommand({
              RequestItems: { [tableName]: batch },
            }),
          );
        }
      }
    } catch (error) {
      console.warn("テーブルクリアに失敗しました:", error);
    }
  }
}
