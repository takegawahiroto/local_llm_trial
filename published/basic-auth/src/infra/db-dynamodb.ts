import { QueryCommand as DocQueryCommand } from "@aws-sdk/lib-dynamodb";
import {
  createLogger,
  type TransactionAdapter,
  type TransactionHandle,
} from "@pkshatechnology/ags-swe-shared";
import {
  type DynamoDBTransaction,
  defineDynamoDBTableWithSK,
} from "@pkshatechnology/ags-swe-shared/transaction/dynamodb";
import { type BasicAuthInfoRepository, type UserAuthInfo, userAuthInfoSchema } from "../types.js";

const logger = createLogger("DynamoDBBasicAuthInfoRepository");

export const basicAuthInfoTable = defineDynamoDBTableWithSK({
  KeySchema: [
    { AttributeName: "PK", KeyType: "HASH" }, // Primary Key
    { AttributeName: "SK", KeyType: "RANGE" }, // Sort Key
  ],
  AttributeDefinitions: [
    { AttributeName: "PK", AttributeType: "S" }, // String type for username
    { AttributeName: "SK", AttributeType: "S" }, // String type for fixed value "USER"
    { AttributeName: "userId", AttributeType: "S" }, // String type for userId (GSI key)
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: "UserIdIndex",
      KeySchema: [
        { AttributeName: "userId", KeyType: "HASH" },
        { AttributeName: "PK", KeyType: "RANGE" },
      ],
      Projection: {
        ProjectionType: "KEYS_ONLY",
      },
    },
  ],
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
      return userAuthInfoSchema.parse({
        userId: item.userId,
        username: item.username,
        hashedPassword: item.hashedPassword,
        salt: item.salt,
      } satisfies UserAuthInfo);
    } catch (error) {
      logger.error(`Failed to get user auth info by username: ${username}`, {
        error: error instanceof Error ? error : new Error(String(error)),
      });
      throw new Error(`Failed to get user auth info by username: ${error}`);
    }
  }

  async saveUserAuthInfo(tx: TransactionHandle, userAuthInfo: UserAuthInfo): Promise<void> {
    try {
      const transaction = this.adapter.toNative(tx);

      // 既存レコードを確認
      const existingById = await this.checkUserIdExists(tx, userAuthInfo.userId);
      const existingByUsername = await this.getUserAuthInfoByUsername(tx, userAuthInfo.username);

      // id, username両方が重複していない場合は新規挿入
      if (!existingById.exists && !existingByUsername) {
        const item = {
          userId: userAuthInfo.userId,
          username: userAuthInfo.username,
          hashedPassword: userAuthInfo.hashedPassword,
          salt: userAuthInfo.salt,
          PK: userAuthInfo.username,
          SK: "USER",
        };

        transaction.addItem({
          Put: {
            TableName: this.tableName,
            Item: item,
          },
        });
        return;
      }

      // userIdが重複している場合は更新
      if (existingById.exists) {
        // 異なるusernameを使おうとしている場合、そのusernameが既に存在するかチェック
        if (existingById.username !== userAuthInfo.username && existingByUsername) {
          throw new Error(`Username '${userAuthInfo.username}' is already taken by another user`);
        }

        // 既存レコードを削除（PKが変わる可能性があるため）
        if (existingById.username !== userAuthInfo.username) {
          transaction.addItem({
            Delete: {
              TableName: this.tableName,
              Key: {
                PK: existingById.username,
                SK: "USER",
              },
            },
          });
        }

        // 新しいレコードを挿入/更新
        const item = {
          userId: userAuthInfo.userId,
          username: userAuthInfo.username,
          hashedPassword: userAuthInfo.hashedPassword,
          salt: userAuthInfo.salt,
          PK: userAuthInfo.username,
          SK: "USER",
        };

        transaction.addItem({
          Put: {
            TableName: this.tableName,
            Item: item,
          },
        });
        return;
      }

      // usernameが重複している場合はエラー（異なるuserIdで同じusernameは許可しない）
      if (existingByUsername) {
        throw new Error(`Username '${userAuthInfo.username}' is already taken`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("already taken")) {
        throw error;
      }
      throw new Error(`Failed to save user auth info: ${error}`);
    }
  }

  async deleteUserAuthInfoByUsername(tx: TransactionHandle, username: string): Promise<void> {
    try {
      const transaction = this.adapter.toNative(tx);

      transaction.addItem({
        Delete: {
          TableName: this.tableName,
          Key: {
            PK: username,
            SK: "USER",
          },
        },
      });
    } catch (error) {
      logger.error(`Failed to delete user auth info by username: ${username}`, {
        error: error instanceof Error ? error : new Error(String(error)),
      });
      throw new Error(`Failed to delete user auth info by username: ${error}`);
    }
  }

  private async checkUserIdExists(
    tx: TransactionHandle,
    userId: string,
  ): Promise<{ exists: boolean; username?: string }> {
    try {
      const command = new DocQueryCommand({
        TableName: this.tableName,
        IndexName: "UserIdIndex",
        KeyConditionExpression: "userId = :userId",
        ExpressionAttributeValues: {
          ":userId": userId,
        },
        ProjectionExpression: "userId",
        Limit: 1,
      });

      const transaction = this.adapter.toNative(tx);
      const result = await transaction.client.send(command);

      if (!result.Items || result.Items.length === 0) {
        return { exists: false };
      }

      return { exists: true, username: result.Items[0].PK };
    } catch (error) {
      logger.error(`Failed to check userId exists: ${userId}`, {
        error: error instanceof Error ? error : new Error(String(error)),
      });
      throw new Error(`Failed to check userId exists: ${error}`);
    }
  }
}
