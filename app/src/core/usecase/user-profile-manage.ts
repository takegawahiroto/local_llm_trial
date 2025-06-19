import { type TransactionManager, throwIfCustomError } from "@shared";

import { UserAlreadyExistsError } from "@/domain/user/error";
import { UserId, UserModel, type UserModelInput } from "@/domain/user/model";
import type { UserRepository } from "@/domain/user/repository";

/**
 * ユーザープロファイル
 */
export type UserProfile = Omit<UserModelInput, never>;

/**
 * ユーザ情報ユースケース
 */
export interface UserProfileUseCase {
  /**
   * 全ユーザーのIDリストを取得
   *
   * @returns ユーザーIDの配列
   */
  listUsers: () => Promise<UserId[]>;

  /**
   * 指定されたIDのユーザー情報を取得
   *
   * ユーザーが存在しない場合はnullを返す。
   *
   * @param userId - 取得するユーザーのID
   * @returns UserProfileまたはnull
   */
  getUser: (userId: string) => Promise<UserProfile | null>;

  /**
   * 指定されたIDのユーザーを削除
   *
   * @param userId - 削除するユーザーのID
   * @returns 削除成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  deleteUser: (userId: string) => Promise<void>;

  /**
   * 新しいユーザーを作成
   *
   * @param profile - 作成するユーザーのプロファイル情報（IDは自動生成）
   * @returns 作成されたユーザーのIDまたはエラーを含むPromise<Result>
   */
  createUser: (profile: Omit<UserProfile, "id">) => Promise<UserId>;

  /**
   * 既存ユーザーの情報を更新
   *
   * @param profile - 更新するユーザーのプロファイル情報
   * @returns 更新成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  updateUser: (profile: UserProfile) => Promise<void>;
}

/**
 * ユーザー管理ユースケース実装クラス
 */
export class UserProfileUseCaseImpl implements UserProfileUseCase {
  private readonly transactionManager: TransactionManager;

  /** ユーザーデータアクセス用リポジトリ */
  private readonly userRepo: UserRepository;

  /**
   * コンストラクタ
   *
   * @param userRepo - ユーザーリポジトリインスタンス
   */
  constructor(transactionManager: TransactionManager, userRepo: UserRepository) {
    this.userRepo = userRepo;
    this.transactionManager = transactionManager;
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
