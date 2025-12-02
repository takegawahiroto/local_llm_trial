import { type TransactionManager, throwIfCustomError } from "@ags-swe/shared";
import { z } from "zod";
import { UserId, UserModel } from "../domain/user/index.js";
import type { UserRepository } from "../domain/user/repository.js";
import type { IconGeneratorPort } from "../ports/icon-generator.js";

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
}): Promise<UserModel | null> => {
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
  icon: z
    .string()
    .max(7_000_000, "The image data is too large") // 約5MBのBase64データに相当
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Invalid Base64 string")
    .optional(),
  generateIcon: z.boolean().optional().default(false),
});

/**
 * ユーザー更新用入力データ
 */
export type UpsertUserInput = z.input<typeof UpsertUserInputSchema>;

/**
 * ユーザー作成・更新
 */
export const upsertUser = async ({
  input,
  transactionManager,
  iconGenerator,
  userRepository,
}: {
  input: UpsertUserInput;
  transactionManager: TransactionManager;
  iconGenerator: IconGeneratorPort;
  userRepository: UserRepository;
}): Promise<UserId> => {
  try {
    const validatedInput = UpsertUserInputSchema.parse(input);
    let icon: string | undefined = validatedInput.icon;
    if (validatedInput.generateIcon) {
      icon = await iconGenerator.generateIcon(input.id, 64);
    }

    const user = UserModel.fromObject({ ...validatedInput, icon });
    await transactionManager.executeInTx(async (tx) => {
      await userRepository.saveUser(tx, user);
    });
    return user.id;
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to update user", { cause: error });
  }
};
