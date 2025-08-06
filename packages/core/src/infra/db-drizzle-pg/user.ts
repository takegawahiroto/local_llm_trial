import type { TransactionAdapter, Tx } from "@pkshatechnology/ags-swe-shared";
import type { DrizzlePgTransaction } from "@pkshatechnology/ags-swe-shared/transaction/drizzle-pg";
import { eq } from "drizzle-orm";
import { type UserId, UserModel } from "../../domain/user/model.js";
import type { UserRepository } from "../../domain/user/repository.js";
import { users } from "./schema.js";

/** Drizzle ORMを使用したユーザーリポジトリの実装 */
export class DrizzleUserRepository implements UserRepository {
  private readonly transactionAdapter: TransactionAdapter<DrizzlePgTransaction>;

  constructor(transactionAdapter: TransactionAdapter<DrizzlePgTransaction>) {
    this.transactionAdapter = transactionAdapter;
  }

  async getUserById(tx: Tx, userId: UserId): Promise<UserModel | null> {
    const transaction = this.transactionAdapter.toNative(tx);
    const result = await transaction.select().from(users).where(eq(users.id, userId));

    if (result.length === 0) {
      return null;
    }

    const user = result[0];
    return UserModel.fromObject({
      id: user.id,
      name: user.name ?? undefined,
      department: user.department ?? undefined,
      icon: user.icon ?? undefined,
      roles: user.roles ?? ["default"],
    });
  }

  async listUsers(tx: Tx): Promise<UserId[]> {
    const transaction = this.transactionAdapter.toNative(tx);
    const result = await transaction.select({ id: users.id }).from(users);

    return result.map((user) => user.id as UserId);
  }

  async saveUser(tx: Tx, user: UserModel): Promise<void> {
    const transaction = this.transactionAdapter.toNative(tx);

    const userData = {
      id: user.id,
      name: user.name ?? null,
      department: user.department ?? null,
      icon: user.icon ?? null,
      roles: user.roles ?? ["default"],
      updatedAt: new Date(),
    };

    await transaction
      .insert(users)
      .values({
        ...userData,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.id,
        set: userData,
      });
  }

  async deleteUser(tx: Tx, userId: UserId): Promise<void> {
    const transaction = this.transactionAdapter.toNative(tx);

    await transaction.delete(users).where(eq(users.id, userId));
  }
}
