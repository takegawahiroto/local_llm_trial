import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import {
  UserAlreadyExistsError,
  UserId,
  UserModel,
  type UserModelInput,
} from "../domain/user/index.js";
import type { UserRepository } from "../domain/user/repository.js";

/**
 * ユーザープロファイル
 */
export type UserProfile = Omit<UserModelInput, never>;

/**
 * ユーザー管理ユースケース実装クラス
 */
export class UserProfileUseCase {
  private readonly transactionManager: TransactionManager;

  /** ユーザーデータアクセス用リポジトリ */
  private readonly userRepo: UserRepository;

  /**
   * コンストラクタ
   *
   * @param userRepo - ユーザーリポジトリインスタンス
   */
  constructor(deps: { transactionManager: TransactionManager; userRepository: UserRepository }) {
    this.userRepo = deps.userRepository;
    this.transactionManager = deps.transactionManager;
  }

  async listUsers(): Promise<UserId[]> {
    try {
      return this.transactionManager.executeInTx(async (tx) => {
        return await this.userRepo.listUsers(tx);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to list users", { cause: error });
    }
  }

  async getUser(userId: string): Promise<UserProfile | null> {
    try {
      return this.transactionManager.executeInTx(async (tx) => {
        return await this.userRepo.getUserById(tx, UserId.fromString(userId));
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get user", { cause: error });
    }
  }

  async createUser(userProfile: Omit<UserProfile, "id">): Promise<UserId> {
    try {
      const user = UserModel.create(userProfile);

      const existingUser = await this.transactionManager.executeInTx(async (tx) => {
        return await this.userRepo.getUserById(tx, user.id);
      });
      if (existingUser) {
        throw new UserAlreadyExistsError(`User already exists: ${user.id}`);
      }

      await this.transactionManager.executeInTx(async (tx) => {
        await this.userRepo.saveUser(tx, user);
      });
      return user.id;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to create user", { cause: error });
    }
  }

  async updateUser(userProfile: UserProfile): Promise<void> {
    try {
      const user = UserModel.fromObject(userProfile);
      await this.transactionManager.executeInTx(async (tx) => {
        await this.userRepo.saveUser(tx, user);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to update user", { cause: error });
    }
  }

  async deleteUser(userId: string): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        await this.userRepo.deleteUser(tx, UserId.fromString(userId));
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete user", { cause: error });
    }
  }
}
