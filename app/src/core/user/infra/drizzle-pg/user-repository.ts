import { eq } from "drizzle-orm";

import type { DrizzlePgTransaction } from "@core/shared/transaction/drizzle-pg";
import type { TransactionManager } from "@core/shared";
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository } from "../../domain/repository";
import type { UserAuthInfo } from "../../usecase";
import { users, userCredentials } from "./schema";

/**
 * Drizzle implementation of UserRepository
 */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly transactionManager: TransactionManager<DrizzlePgTransaction>) {}

  async listUsers(): Promise<UserId[]> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      const result = await transaction.select({ id: users.id }).from(users);

      const userIds: UserId[] = [];
      for (const row of result) {
        const userId = UserId.fromString(row.id);
        userIds.push(userId);
      }

      return userIds;
    } catch (error) {
      throw new Error("Failed to list users", { cause: error });
    }
  }

  async getUserById(userId: UserId): Promise<UserModel | null> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      const result = await transaction
        .select()
        .from(users)
        .where(eq(users.id, userId as string))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      const userModel = UserModel.fromObject({
        id: row.id,
        name: row.name || undefined,
        roles: row.roles || ["default"],
        department: row.department || undefined,
      });

      return userModel;
    } catch (error) {
      throw new Error("Failed to get user by ID", { cause: error });
    }
  }

  async saveUser(user: UserModel): Promise<void> {
    try {
      const now = new Date();
      const transaction = this.transactionManager.getCurrentTx();

      await transaction
        .insert(users)
        .values({
          id: user.id as string,
          name: user.name || null,
          roles: user.roles || null,
          department: user.department || null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: users.id,
          set: {
            name: user.name || null,
            roles: user.roles || null,
            department: user.department || null,
            updatedAt: now,
          },
        });
    } catch (error) {
      throw new Error("Failed to save user", { cause: error });
    }
  }

  async deleteUser(userId: UserId): Promise<void> {
    try {
      const transaction = this.transactionManager.getCurrentTx();
      await transaction.delete(users).where(eq(users.id, userId as string));
    } catch (error) {
      throw new Error("Failed to delete user", { cause: error });
    }
  }

  async getUserAuthInfoByUsername(username: string): Promise<UserAuthInfo | null> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      const result = await transaction
        .select({
          userId: userCredentials.userId,
          hashedPassword: userCredentials.hashedPassword,
        })
        .from(userCredentials)
        .where(eq(userCredentials.username, username))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      return {
        userId: UserId.fromString(row.userId),
        hashedPassword: row.hashedPassword,
      };
    } catch (error) {
      throw new Error("Failed to get user auth info by username", { cause: error });
    }
  }
}
