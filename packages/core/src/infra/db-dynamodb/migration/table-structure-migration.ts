/**
 * DynamoDB テーブル構造最適化のためのデータ移行スクリプト
 * 
 * 実行内容:
 * 1. Documents テーブル: ownerId+SK → id+SK への移行
 * 2. Chat Sessions テーブル: userId+SK → id+SK への移行
 * 3. 新しいGSI構成への対応
 */

import { DynamoDBClient, ScanCommand, BatchWriteItemCommand } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocument } from "@aws-sdk/lib-dynamodb";

interface MigrationConfig {
  region: string;
  documentsTableName: string;
  sessionsTableName: string;
  dryRun: boolean;
}

export class TableStructureMigration {
  private readonly client: DynamoDBClient;
  private readonly docClient: DynamoDBDocument;
  private readonly config: MigrationConfig;

  constructor(config: MigrationConfig) {
    this.config = config;
    this.client = new DynamoDBClient({ region: config.region });
    this.docClient = DynamoDBDocument.from(this.client);
  }

  /**
   * 全移行処理の実行
   */
  async execute(): Promise<void> {
    console.log(`🚀 開始: DynamoDB最適化移行 (DRY_RUN: ${this.config.dryRun})`);
    
    try {
      // 1. Documents テーブルの移行
      await this.migrateDocumentsTable();
      
      // 2. Chat Sessions テーブルの移行
      await this.migrateSessionsTable();
      
      console.log("✅ 移行完了");
    } catch (error) {
      console.error("❌ 移行失敗:", error);
      throw error;
    }
  }

  /**
   * Documents テーブルの移行
   * 
   * 変更内容:
   * - PK: ownerId → id
   * - SK: uploadedAt#id → id (将来拡張用に同じ値)
   * - GSI: DocumentIdIndex → OwnerDocumentsIndex
   */
  private async migrateDocumentsTable(): Promise<void> {
    console.log("📄 Documents テーブル移行開始");
    
    const scanParams = {
      TableName: this.config.documentsTableName,
    };

    let lastEvaluatedKey: any = undefined;
    let totalItems = 0;
    let migratedItems = 0;

    do {
      const scanCommand = new ScanCommand({
        ...scanParams,
        ExclusiveStartKey: lastEvaluatedKey,
      });

      const result = await this.client.send(scanCommand);
      
      if (result.Items && result.Items.length > 0) {
        totalItems += result.Items.length;
        
        // バッチでアイテムを移行
        const migratedCount = await this.migrateDocumentsBatch(result.Items);
        migratedItems += migratedCount;
      }
      
      lastEvaluatedKey = result.LastEvaluatedKey;
    } while (lastEvaluatedKey);

    console.log(`📄 Documents移行完了: ${migratedItems}/${totalItems} 件`);
  }

  /**
   * Documents テーブルのバッチ移行
   */
  private async migrateDocumentsBatch(items: any[]): Promise<number> {
    const writeRequests = items.map((item) => {
      // 既存アイテムの削除
      const deleteRequest = {
        DeleteRequest: {
          Key: {
            ownerId: item.ownerId,
            SK: item.SK,
          },
        },
      };

      // 新しい構造でのアイテム作成
      const newItem = {
        id: item.id,
        SK: item.id, // 将来拡張用に同じ値
        ownerId: item.ownerId,
        filename: item.filename,
        filePath: item.filePath,
        fileSize: item.fileSize,
        mimeType: item.mimeType,
        analysisResult: item.analysisResult,
        uploadedAt: item.uploadedAt,
        analyzedAt: item.analyzedAt,
      };

      const putRequest = {
        PutRequest: {
          Item: newItem,
        },
      };

      return [deleteRequest, putRequest];
    }).flat();

    // バッチ書き込み実行
    if (!this.config.dryRun) {
      // DynamoDBのバッチ制限（25項目）に分割
      const chunks = this.chunkArray(writeRequests, 25);
      
      for (const chunk of chunks) {
        const batchCommand = new BatchWriteItemCommand({
          RequestItems: {
            [this.config.documentsTableName]: chunk,
          },
        });
        
        await this.client.send(batchCommand);
      }
    } else {
      console.log(`  📄 DRY_RUN: ${items.length} Documents アイテム移行予定`);
    }

    return items.length;
  }

  /**
   * Chat Sessions テーブルの移行
   * 
   * 変更内容:
   * - PK: userId → id
   * - SK: lastUpdatedAt#documentId#id → id (将来拡張用に同じ値)
   * - 追加属性: userId#documentId (GSI用)
   * - GSI: SessionIdIndex → UserSessionsIndex + UserDocumentSessionsIndex
   */
  private async migrateSessionsTable(): Promise<void> {
    console.log("💬 Chat Sessions テーブル移行開始");
    
    const scanParams = {
      TableName: this.config.sessionsTableName,
    };

    let lastEvaluatedKey: any = undefined;
    let totalItems = 0;
    let migratedItems = 0;

    do {
      const scanCommand = new ScanCommand({
        ...scanParams,
        ExclusiveStartKey: lastEvaluatedKey,
      });

      const result = await this.client.send(scanCommand);
      
      if (result.Items && result.Items.length > 0) {
        totalItems += result.Items.length;
        
        // バッチでアイテムを移行
        const migratedCount = await this.migrateSessionsBatch(result.Items);
        migratedItems += migratedCount;
      }
      
      lastEvaluatedKey = result.LastEvaluatedKey;
    } while (lastEvaluatedKey);

    console.log(`💬 Sessions移行完了: ${migratedItems}/${totalItems} 件`);
  }

  /**
   * Chat Sessions テーブルのバッチ移行
   */
  private async migrateSessionsBatch(items: any[]): Promise<number> {
    const writeRequests = items.map((item) => {
      // 既存アイテムの削除
      const deleteRequest = {
        DeleteRequest: {
          Key: {
            userId: item.userId,
            SK: item.SK,
          },
        },
      };

      // 新しい構造でのアイテム作成
      const newItem = {
        id: item.id,
        SK: item.id, // 将来拡張用に同じ値
        userId: item.userId,
        documentId: item.documentId,
        "userId#documentId": `${item.userId}#${item.documentId}`, // GSI用複合キー
        deleted: item.deleted,
        lastUpdatedAt: item.lastUpdatedAt,
        createdAt: item.createdAt,
      };

      const putRequest = {
        PutRequest: {
          Item: newItem,
        },
      };

      return [deleteRequest, putRequest];
    }).flat();

    // バッチ書き込み実行
    if (!this.config.dryRun) {
      // DynamoDBのバッチ制限（25項目）に分割
      const chunks = this.chunkArray(writeRequests, 25);
      
      for (const chunk of chunks) {
        const batchCommand = new BatchWriteItemCommand({
          RequestItems: {
            [this.config.sessionsTableName]: chunk,
          },
        });
        
        await this.client.send(batchCommand);
      }
    } else {
      console.log(`  💬 DRY_RUN: ${items.length} Sessions アイテム移行予定`);
    }

    return items.length;
  }

  /**
   * 配列を指定サイズのチャンクに分割
   */
  private chunkArray<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }
}

/**
 * 移行スクリプトの実行
 */
async function runMigration() {
  const config: MigrationConfig = {
    region: process.env.AWS_REGION || "ap-northeast-1",
    documentsTableName: process.env.DOCUMENTS_TABLE_NAME || "documents",
    sessionsTableName: process.env.SESSIONS_TABLE_NAME || "chat-sessions",
    dryRun: process.env.DRY_RUN === "true",
  };

  const migration = new TableStructureMigration(config);
  await migration.execute();
}

// スクリプトとして実行された場合
if (require.main === module) {
  runMigration().catch(console.error);
}

export { runMigration };