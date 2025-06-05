import type { Tx } from "../../../shared";
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository } from "../../domain/repository";

import { UserManegementDomainError } from "../../domain/error";

const ErrCodes = UserManegementDomainError.codes;

const users: Record<string, UserModel> = {};

/**
 * In-memory implementation of UserRepository * In-memory implementation of UserRepository
 */
export class InMemoryUserRepository implements UserRepository {
  async listUsers(tx: Tx): Promise<UserId[]> {
    return Object.keys(users).map((id) => new UserId(id));
  }

  async getUserById(tx: Tx, userId: UserId): Promise<UserModel | null> {
    const user = users[userId.value];
    return user || null;
  }

  async saveUser(tx: Tx, user: UserModel): Promise<void> {
    users[user.id.value] = user;
  }

  async deleteUser(tx: Tx, userId: UserId): Promise<void> {
    if (!users[userId.value]) {
      throw new UserManegementDomainError(
        `User with ID ${userId.value} not found`,
        ErrCodes.USER_NOT_FOUND,
      );
    }
    delete users[userId.value];
  }
}

