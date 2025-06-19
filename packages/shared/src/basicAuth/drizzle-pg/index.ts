import type { TransactionAdapter, TransactionHandle } from "@shared/transaction";
import { eq } from "drizzle-orm";

import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { PgliteDatabase } from "drizzle-orm/pglite";

import type { BasicAuthInfoRepository, UserAuthInfo } from "../domain";

export type DrizzlePgDatabase = PgliteDatabase | NodePgDatabase;
export type DrizzlePgTransaction = Parameters<Parameters<DrizzlePgDatabase["transaction"]>[0]>[0];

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
      await this.transactionAdapter
        .toNative(tx)
        .insert(userCredentialsTable)
        .values({
          id: userAuthInfo.userId, // Assuming userId is unique and used as the primary key
          userId: userAuthInfo.userId,
          username: userAuthInfo.username,
          hashedPassword: userAuthInfo.hashedPassword,
          salt: userAuthInfo.salt,
        })
        .onConflictDoUpdate({
          target: userCredentialsTable.id,
          set: {
            username: userAuthInfo.username,
            hashedPassword: userAuthInfo.hashedPassword,
            salt: userAuthInfo.salt,
            updatedAt: new Date(), // Update timestamp on conflict
          },
        });
    } catch (error) {
      throw new Error("Failed to save user auth info", { cause: error });
    }
  }
}
