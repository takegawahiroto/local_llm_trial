import { eq } from "drizzle-orm";

import type { Tx, TransactionAdapter, DrizzlePgTransaction } from "../../../shared";
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository } from "../../domain/repository";

import { UserManegementDomainError } from "../../domain/error";

const ErrCodes = UserManegementDomainError.codes;

const users: Record<string, UserModel> = {};

/**
 * Drizzle implementation of UserRepository
 */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async listUsers(tx: Tx): Promise<UserId[]> {}

  async getUserById(tx: Tx, userId: UserId): Promise<UserModel | null> {}

  async saveUser(tx: Tx, user: UserModel): Promise<void> {}

  async deleteUser(tx: Tx, userId: UserId): Promise<void> {}
}
