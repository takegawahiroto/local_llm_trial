import type { DynamoDBDocumentClient, TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionalDatabase } from "./index.js";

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

/**
 * DynamoDB transaction type
 */
export interface DynamoDBTransaction {
  client: DynamoDBDocumentClient;
  addItem: (item: TransactionItem) => void;
  items: TransactionItem[];
}

export type TransactionItem = NonNullable<TransactWriteCommandInput["TransactItems"]>[0];

/**
 * DynamoDB transaction implementation
 */
class DynamoDBTransactionImpl implements DynamoDBTransaction {
  public items: TransactionItem[] = [];
  private committed = false;
  private rolledBack = false;

  constructor(public readonly client: DynamoDBDocumentClient) {}

  addItem(item: TransactionItem): void {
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
