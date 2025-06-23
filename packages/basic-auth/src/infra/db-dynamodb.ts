import { PutCommand, QueryCommand as DocQueryCommand } from "@aws-sdk/lib-dynamodb";
import type { TransactionAdapter, TransactionHandle } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import type { BasicAuthInfoRepository } from "../domain/repository.js";
import { UserAuthInfo } from "../domain/model.js";

/**
 * DynamoDB Basic Auth Repository (Non-transactional)
 */
export class DynamoDBBasicAuthInfoRepository implements BasicAuthInfoRepository {
  private readonly adapter: TransactionAdapter<DynamoDBTransaction>;
  private readonly tableName: string;

  constructor(
    adapter: TransactionAdapter<DynamoDBTransaction>,
    tableName: string = "basic-auth-users",
  ) {
    this.adapter = adapter;
    this.tableName = tableName;
  }

  async getUserAuthInfoByUsername(
    tx: TransactionHandle,
    username: string,
  ): Promise<UserAuthInfo | null> {
    try {
      const command = new DocQueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :username AND SK = :sk",
        ExpressionAttributeValues: {
          ":username": username,
          ":sk": "USER",
        },
        Limit: 1,
      });

      const transaction = this.adapter.toNative(tx);
      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        return null;
      }

      const item = result.Items[0];
      return UserAuthInfo.fromObject({
        userId: item.userId,
        username: item.username,
        hashedPassword: item.hashedPassword,
        salt: item.salt,
      });
    } catch (error) {
      throw new Error(`Failed to get user auth info by username: ${error}`);
    }
  }

  async saveUserAuthInfo(tx: TransactionHandle, userAuthInfo: UserAuthInfo): Promise<void> {
    try {
      const item = {
        userId: userAuthInfo.userId,
        username: userAuthInfo.username,
        hashedPassword: userAuthInfo.hashedPassword,
        salt: userAuthInfo.salt,
        // Composite Key設計: PK = username, SK = "USER" (固定値)
        PK: userAuthInfo.username,
        SK: "USER",
      };
      const transaction = this.adapter.toNative(tx);
      transaction.addItem({
        Put: {
          TableName: this.tableName,
          Item: item,
          ConditionExpression: "attribute_not_exists(PK)", // ユーザー名が既に存在しないことを確認
        },
      });
    } catch (error) {
      throw new Error(`Failed to save user auth info: ${error}`);
    }
  }
}
