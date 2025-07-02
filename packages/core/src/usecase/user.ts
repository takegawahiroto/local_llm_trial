import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
import { UserId, UserModel, type UserModelInput } from "../domain/user/index.js";
import type { UserRepository } from "../domain/user/repository.js";

/**
 * ユーザープロファイル
 */
export type UserProfile = Omit<UserModelInput, never>;

/**
 * ユーザー一覧取得
 */
export const listUsers = async ({
  transactionManager,
  userRepository,
}: {
  transactionManager: TransactionManager;
  userRepository: UserRepository;
}): Promise<UserId[]> => {
  try {
    return transactionManager.executeInTx(async (tx) => {
      return await userRepository.listUsers(tx);
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to list users", { cause: error });
  }
};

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
 * ユーザー取得
 */
export const getUser = async ({
  input,
  transactionManager,
  userRepository,
}: {
  input: GetUserInput;
  transactionManager: TransactionManager;
  userRepository: UserRepository;
}): Promise<UserProfile | null> => {
  try {
    const validatedInput = GetUserInputSchema.parse(input);
    return transactionManager.executeInTx(async (tx) => {
      return await userRepository.getUserById(tx, UserId.fromString(validatedInput.userId));
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get user", { cause: error });
  }
};

/**
 * ユーザー更新用入力データのzodスキーマ
 */
export const UpsertUserInputSchema = z.object({
  id: z.string().min(1, "User ID is required"),
  name: z.string().min(1, "Name is required").optional(),
  department: z.string().min(1, "Department is required").optional(),
  roles: z.string().array().optional(),
});

/**
 * ユーザー更新用入力データ
 */
export type UpsertUserInput = z.infer<typeof UpsertUserInputSchema>;

/**
 * ユーザー作成・更新
 */
export const upsertUser = async ({
  input,
  transactionManager,
  userRepository,
}: {
  input: UpsertUserInput;
  transactionManager: TransactionManager;
  userRepository: UserRepository;
}): Promise<UserId> => {
  try {
    const validatedInput = UpsertUserInputSchema.parse(input);
    const user = UserModel.fromObject(validatedInput);
    await transactionManager.executeInTx(async (tx) => {
      await userRepository.saveUser(tx, user);
    });
    return user.id;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to update user", { cause: error });
  }
};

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
 * ユーザー削除
 */
export const deleteUser = async ({
  input,
  transactionManager,
  userRepository,
}: {
  input: DeleteUserInput;
  transactionManager: TransactionManager;
  userRepository: UserRepository;
}): Promise<void> => {
  try {
    const validatedInput = DeleteUserInputSchema.parse(input);
    await transactionManager.executeInTx(async (tx) => {
      await userRepository.deleteUser(tx, UserId.fromString(validatedInput.userId));
    });
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to delete user", { cause: error });
  }
};
