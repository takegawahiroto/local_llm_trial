import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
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
 * ユーザー取得用入力データのzodスキーマ
 */
export const GetUserInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
});

/**
 * ユーザー取得用入力データ
 */
export type GetUserInput = z.infer<typeof GetUserInputSchema>;

/**
 * ユーザー作成用入力データのzodスキーマ
 */
export const CreateUserInputSchema = z.object({
  name: z.string().min(1, "Name is required").optional(),
  department: z.string().min(1, "Department is required").optional(),
  roles: z.string().array().optional(),
});

/**
 * ユーザー作成用入力データ
 */
export type CreateUserInput = z.infer<typeof CreateUserInputSchema>;

/**
 * ユーザー更新用入力データのzodスキーマ
 */
export const UpdateUserInputSchema = z.object({
  id: z.string().min(1, "User ID is required"),
  name: z.string().min(1, "Name is required").optional(),
  department: z.string().min(1, "Department is required").optional(),
  roles: z.string().array().optional(),
});

/**
 * ユーザー更新用入力データ
 */
export type UpdateUserInput = z.infer<typeof UpdateUserInputSchema>;

/**
 * ユーザー削除用入力データのzodスキーマ
 */
export const DeleteUserInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
});

/**
 * ユーザー削除用入力データ
 */
export type DeleteUserInput = z.infer<typeof DeleteUserInputSchema>;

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

  async getUser(input: GetUserInput): Promise<UserProfile | null> {
    try {
      const validatedInput = GetUserInputSchema.parse(input);
      return this.transactionManager.executeInTx(async (tx) => {
        return await this.userRepo.getUserById(tx, UserId.fromString(validatedInput.userId));
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get user", { cause: error });
    }
  }

  async createUser(input: CreateUserInput): Promise<UserId> {
    try {
      const validatedInput = CreateUserInputSchema.parse(input);
      const user = UserModel.create(validatedInput);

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

  async updateUser(input: UpdateUserInput): Promise<void> {
    try {
      const validatedInput = UpdateUserInputSchema.parse(input);
      const user = UserModel.fromObject(validatedInput);
      await this.transactionManager.executeInTx(async (tx) => {
        await this.userRepo.saveUser(tx, user);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to update user", { cause: error });
    }
  }

  async deleteUser(input: DeleteUserInput): Promise<void> {
    try {
      const validatedInput = DeleteUserInputSchema.parse(input);
      await this.transactionManager.executeInTx(async (tx) => {
        await this.userRepo.deleteUser(tx, UserId.fromString(validatedInput.userId));
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete user", { cause: error });
    }
  }
}
