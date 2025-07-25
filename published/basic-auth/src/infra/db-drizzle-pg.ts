import type { TransactionAdapter, TransactionHandle } from "@pkshatechnology/ags-swe-shared";
import type { DrizzlePgTransaction } from "@pkshatechnology/ags-swe-shared/transaction/drizzle-pg";
import { eq } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { BasicAuthInfoRepository, UserAuthInfo } from "../types.js";

/**
 * User credentials table schema
 */
export const userCredentialsTable = pgTable("user_credentials", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  username: text("username").unique().notNull(),
  hashedPassword: text("hashed_password").notNull(),
  salt: text("salt").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Drizzle implementation of UserRepository
 */
export class DrizzlePgBasicAuthInfoRepository implements BasicAuthInfoRepository {
  private readonly transactionAdapter: TransactionAdapter<DrizzlePgTransaction>;

  constructor(transaction: TransactionAdapter<DrizzlePgTransaction>) {
    this.transactionAdapter = transaction;
  }

  async getUserAuthInfoByUsername(
    tx: TransactionHandle,
    username: string,
  ): Promise<UserAuthInfo | null> {
    try {
      const result = await this.transactionAdapter
        .toNative(tx)
        .select({
          userId: userCredentialsTable.userId,
          username: userCredentialsTable.username,
          hashedPassword: userCredentialsTable.hashedPassword,
          salt: userCredentialsTable.salt,
        })
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.username, username))
        .limit(1);

      if (result.length === 0) {
        return null; // No user found with the given username
      }

      const row = result[0];
      return {
        userId: row.userId,
        username: row.username,
        hashedPassword: row.hashedPassword,
        salt: row.salt,
      };
    } catch (error) {
      throw new Error("Failed to get user auth info by username", { cause: error });
    }
  }

  async saveUserAuthInfo(tx: TransactionHandle, userAuthInfo: UserAuthInfo): Promise<void> {
    try {
      const nativeTx = this.transactionAdapter.toNative(tx);

      // 既存レコードを確認
      const existingById = await nativeTx
        .select()
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.id, userAuthInfo.userId))
        .limit(1);

      const existingByUsername = await nativeTx
        .select()
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.username, userAuthInfo.username))
        .limit(1);

      // id, username両方が重複していない場合は新規挿入
      if (existingById.length === 0 && existingByUsername.length === 0) {
        await nativeTx.insert(userCredentialsTable).values({
          id: userAuthInfo.userId,
          userId: userAuthInfo.userId,
          username: userAuthInfo.username,
          hashedPassword: userAuthInfo.hashedPassword,
          salt: userAuthInfo.salt,
        });
        return;
      }

      // idが重複している場合は更新
      if (existingById.length > 0) {
        // 異なるusernameを使おうとしている場合、そのusernameが既に存在するかチェック
        if (existingById[0].username !== userAuthInfo.username && existingByUsername.length > 0) {
          throw new Error(`Username '${userAuthInfo.username}' is already taken by another user`);
        }

        await nativeTx
          .update(userCredentialsTable)
          .set({
            username: userAuthInfo.username,
            hashedPassword: userAuthInfo.hashedPassword,
            salt: userAuthInfo.salt,
            updatedAt: new Date(),
          })
          .where(eq(userCredentialsTable.id, userAuthInfo.userId));
        return;
      }

      // usernameが重複している場合はエラー（異なるuserIdで同じusernameは許可しない）
      if (existingByUsername.length > 0) {
        throw new Error(`Username '${userAuthInfo.username}' is already taken`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("already taken")) {
        throw error; // ビジネスロジックエラーはそのまま再スロー
      }
      throw new Error("Failed to save user auth info", { cause: error });
    }
  }

  async deleteUserAuthInfoByUsername(tx: TransactionHandle, username: string): Promise<void> {
    try {
      const nativeTx = this.transactionAdapter.toNative(tx);

      await nativeTx
        .delete(userCredentialsTable)
        .where(eq(userCredentialsTable.username, username));
    } catch (error) {
      throw new Error("Failed to delete user auth info by username", { cause: error });
    }
  }
}
