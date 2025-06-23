import { GetCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import { UserId, UserModel, type UserRepository } from "../../domain/user/index.js";

/**
 * DynamoDBを使用したUserRepositoryの実装
 */
export class DynamoDBUserRepository implements UserRepository {
  private readonly transactionAdapter: TransactionAdapter<DynamoDBTransaction>;
  private readonly tableName: string;

  constructor(
    transactionAdapter: TransactionAdapter<DynamoDBTransaction>,
    tableName: string = "users",
  ) {
    this.transactionAdapter = transactionAdapter;
    this.tableName = tableName;
  }

  async listUsers(tx: Tx): Promise<UserId[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const command = new ScanCommand({
        TableName: this.tableName,
        ProjectionExpression: "#id",
        ExpressionAttributeNames: {
          "#id": "id",
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Items) {
        return [];
      }

      const userIds: UserId[] = [];
      for (const item of result.Items) {
        const userId = UserId.fromString(item.id as string);
        userIds.push(userId);
      }

      return userIds;
    } catch (error) {
      throw new Error("Failed to list users", { cause: error });
    }
  }

  async getUserById(tx: Tx, userId: UserId): Promise<UserModel | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const command = new GetCommand({
        TableName: this.tableName,
        Key: {
          userId: userId as string,
          SK: userId as string,
        },
      });

      const result = await transaction.client.send(command);

      if (!result.Item) {
        return null;
      }

      const item = result.Item;
      const userModel = UserModel.fromObject({
        id: item.id as string,
        name: item.name && item.name !== null ? (item.name as string) : undefined,
        roles: (item.roles as string[]) || ["default"],
        department:
          item.department && item.department !== null ? (item.department as string) : undefined,
      });

      return userModel;
    } catch (error) {
      throw new Error("Failed to get user by ID", { cause: error });
    }
  }

  async saveUser(tx: Tx, user: UserModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);
      const now = new Date().toISOString();

      // DynamoDBの項目を準備（Composite Key構造）
      const item = {
        userId: user.id as string,
        SK: user.id as string,
        id: user.id as string,
        name: user.name || null,
        roles: user.roles || ["default"],
        department: user.department || null,
        createdAt: now,
        updatedAt: now,
      };

      // トランザクションに追加
      transaction.addItem({
        Put: {
          TableName: this.tableName,
          Item: item,
        },
      });
    } catch (error) {
      throw new Error("Failed to save user", { cause: error });
    }
  }

  async deleteUser(tx: Tx, userId: UserId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      // トランザクションに削除操作を追加
      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            userId: userId as string,
            SK: userId as string,
          },
        },
      });
    } catch (error) {
      throw new Error("Failed to delete user", { cause: error });
    }
  }
}
