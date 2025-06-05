import { eq } from "drizzle-orm";

import type { DrizzlePgTransaction, TransactionAdapter, Tx } from "../../../shared";
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository } from "../../domain/repository";
import { users } from "./schema";

import { UserDomainError } from "../../domain/error";

const ErrCodes = UserDomainError.codes;

/**
 * Drizzle implementation of UserRepository
 */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async listUsers(tx: Tx): Promise<UserId[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      const result = await transaction.select({ id: users.id }).from(users);

      const userIds: UserId[] = [];
      for (const row of result) {
        const userId = UserId.fromString(row.id);
        userIds.push(userId);
      }

      return userIds;
    } catch (error) {
      throw new UserDomainError("Failed to list users", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async getUserById(tx: Tx, userId: UserId): Promise<UserModel | null> {
    try {
      const transaction = this.txAdapter.toNative(tx);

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
      throw new UserDomainError("Failed to get user by ID", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async saveUser(tx: Tx, user: UserModel): Promise<void> {
    try {
      const now = new Date();
      const transaction = this.txAdapter.toNative(tx);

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
      throw new UserDomainError("Failed to save user", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async deleteUser(tx: Tx, userId: UserId): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      await transaction.delete(users).where(eq(users.id, userId as string));
    } catch (error) {
      throw new UserDomainError("Failed to delete user", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }
}
