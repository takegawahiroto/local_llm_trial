import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

/**
 * DynamoDB transaction type
 */
export interface DynamoDBTransaction {
  client: DynamoDBDocumentClient;
  items: any[];
  addItem: (item: any) => void;
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
}

/**
 * DynamoDB transaction implementation
 */
export class DynamoDBTransactionImpl implements DynamoDBTransaction {
  public items: any[] = [];
  private committed = false;
  private rolledBack = false;

  constructor(public readonly client: DynamoDBDocumentClient) {}

  addItem(item: any): void {
    if (this.committed || this.rolledBack) {
      throw new Error("Transaction already completed");
    }
    this.items.push(item);
  }

  async commit(): Promise<void> {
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

      const params = {
        TransactItems: this.items,
      };

      const { TransactWriteCommand } = await import("@aws-sdk/lib-dynamodb");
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
