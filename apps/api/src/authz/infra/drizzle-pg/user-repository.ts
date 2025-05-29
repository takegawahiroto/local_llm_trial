import { eq } from "drizzle-orm";
import {
  Result,
  type Tx,
  type TransactionAdapter,
  type DrizzlePgTransaction,
} from "../../../shared";
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository, UserRepositoryError } from "../../domain/repository";
import { users } from "./schema";

/**
 * Drizzle implementation of UserRepository
 */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly txContainer: TransactionAdapter<DrizzlePgTransaction>) {}

  async listUsers(tx: Tx): Promise<Result<UserId[], UserRepositoryError>> {
    try {
      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;

      const result = await transaction.select({ id: users.id }).from(users);

      const userIds: UserId[] = [];
      for (const row of result) {
        const userIdResult = UserId.fromString(row.id);
        if (!userIdResult.success) {
          return Result.err({
            type: "InternalError",
            message: `Invalid user ID in database: ${userIdResult.error.message}`,
          });
        }
        userIds.push(userIdResult.value);
      }

      return Result.ok(userIds);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to list users: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  async getUserById(
    tx: Tx,
    userId: UserId,
  ): Promise<Result<UserModel | null, UserRepositoryError>> {
    try {
      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;

      const result = await transaction
        .select()
        .from(users)
        .where(eq(users.id, userId as string))
        .limit(1);

      if (result.length === 0) {
        return Result.ok(null);
      }

      const row = result[0];
      const userModelResult = UserModel.fromObject({
        id: row.id,
        name: row.name || undefined,
        roles: row.roles || ["default"],
        depertment: row.depertment || undefined,
      });

      if (!userModelResult.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid user data in database: ${userModelResult.error.message}`,
        });
      }

      return Result.ok(userModelResult.value);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to get user by ID: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  async saveUser(tx: Tx, user: UserModel): Promise<Result<UserModel, UserRepositoryError>> {
    try {
      const now = new Date();
      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;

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

      return Result.ok(user);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to save user: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  async deleteUser(tx: Tx, userId: UserId): Promise<Result<void, UserRepositoryError>> {
    try {
      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;
      await transaction.delete(users).where(eq(users.id, userId as string));

      return Result.ok(undefined);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to delete user: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
}
