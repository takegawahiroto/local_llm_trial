import { eq } from "drizzle-orm";

import type { Tx, TransactionAdapter, DrizzlePgTransaction } from "../../../shared";
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository } from "../../domain/repository";
import { users } from "./schema";

import { AuthzDomainError } from "../../domain/error";

const ErrCodes = AuthzDomainError.codes;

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
        const userIdResult = UserId.fromString(row.id);
        if (userIdResult.isErr()) {
          throw new AuthzDomainError(`Invalid user ID in database: ${userIdResult.error.message}`, ErrCodes.DatabseError);
        }
        userIds.push(userIdResult.value);
      }

      return userIds;
    } catch (error) {
      throw new AuthzDomainError("Failed to list users", ErrCodes.DatabseError, {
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
      const userModelResult = UserModel.fromObject({
        id: row.id,
        name: row.name || undefined,
        roles: row.roles || ["default"],
        depertment: row.depertment || undefined,
      });

      if (userModelResult.isErr()) {
        throw new AuthzDomainError(`Invalid user data in database: ${userModelResult.error.message}`, ErrCodes.DatabseError);
      }

      return userModelResult.value;
    } catch (error) {
      throw new AuthzDomainError("Failed to get user by ID", ErrCodes.DatabseError, {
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
          depertment: user.depertment || null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: users.id,
          set: {
            name: user.name || null,
            roles: user.roles || null,
            depertment: user.depertment || null,
            updatedAt: now,
          },
        });
    } catch (error) {
      throw new AuthzDomainError("Failed to save user", ErrCodes.DatabseError, {
        cause: error,
      });
    }
  }

  async deleteUser(tx: Tx, userId: UserId): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      await transaction.delete(users).where(eq(users.id, userId as string));
    } catch (error) {
      throw new AuthzDomainError("Failed to delete user", ErrCodes.DatabseError, {
        cause: error,
      });
    }
  }
}
