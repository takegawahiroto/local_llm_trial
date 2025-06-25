import { QueryCommand as DocQueryCommand } from "@aws-sdk/lib-dynamodb";
import { createLogger, type TransactionAdapter, type TransactionHandle } from "@repo/shared";
import { type DynamoDBTransaction, defineDynamoDBTableWithSK } from "@repo/shared/infra/dynamodb";
import { UserAuthInfo } from "../domain/model.js";
import type { BasicAuthInfoRepository } from "../domain/repository.js";

const logger = createLogger("DynamoDBBasicAuthInfoRepository");

export const basicAuthInfoTable = defineDynamoDBTableWithSK({
  KeySchema: [
    { AttributeName: "PK", KeyType: "HASH" }, // Primary Key
    { AttributeName: "SK", KeyType: "RANGE" }, // Sort Key
  ],
  AttributeDefinitions: [
    { AttributeName: "PK", AttributeType: "S" }, // String type for username
    { AttributeName: "SK", AttributeType: "S" }, // String type for fixed value "USER"
  ],
  LocalSecondaryIndexes: [],
  GlobalSecondaryIndexes: [],
});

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
        KeyConditionExpression: `${basicAuthInfoTable.PK.name} = :username AND ${basicAuthInfoTable.SK.name} = :sk`,
        ExpressionAttributeValues: {
          ":username": username,
          ":sk": "USER",
        },
        Limit: 1,
      });

      const transaction = this.adapter.toNative(tx);
      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        logger.debug(`No user auth info found for username: ${username}`);
        return null;
      }
      logger.debug(`Found user auth info for username: ${username}`);

      const item = result.Items[0];
      return UserAuthInfo.fromObject({
        userId: item.userId,
        username: item.username,
        hashedPassword: item.hashedPassword,
        salt: item.salt,
      });
    } catch (error) {
      logger.error(`Failed to get user auth info by username: ${username}`, {
        error: error instanceof Error ? error : new Error(String(error)),
      });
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
