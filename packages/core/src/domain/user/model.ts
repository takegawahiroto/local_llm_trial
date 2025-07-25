import { z } from "zod";
import { UserValidationError } from "./error.js";

/**
 * ユーザーID値オブジェクト
 */
export type UserId = z.infer<typeof userIdSchema>;

const userIdSchema = z.string().min(1, "User ID cannot be empty").brand<"UserId">();

/**
 * UserId値オブジェクトに関する操作とユーティリティ
 */
export const UserId = {
  /**
   * 文字列からバリデーション付きでUserIdを作成
   *
   * @param id - UserIdに変換する文字列
   * @returns 有効なUserIdまたはエラーを含むResult
   */
  fromString: (id: string): UserId => {
    const validation = userIdSchema.safeParse(id);
    if (!validation.success) {
      throw new UserValidationError(validation.error.message);
    }
    return validation.data;
  },
};

/**
 * ユーザーモデル
 */
export type UserModel = Readonly<z.infer<typeof userModelSchema>>;

/**
 * UserModel作成用の入力型
 */
export type UserModelInput = z.input<typeof userModelSchema>;

const userModelSchema = z
  .object({
    id: userIdSchema,
    icon: z
      .string()
      .max(64 * 1024 * 1024)
      .optional(), // base64エンコードされたアイコン画像
    roles: z.string().array().optional().default(["default"]),
    name: z.string().min(1, "Name is required").optional(),
    department: z.string().min(1, "Department is required").optional(),
  })
  .brand<"UserModel">();

/**
 * UserModelに関する操作とユーティリティ
 *
 * UserModelインスタンスのファクトリメソッド、バリデーション、
 * 操作関数を提供します。
 */
export const UserModel = {
  /**
   * バリデーション付きでプレーンオブジェクトからUserModelを作成
   *
   * @param input - ユーザーデータを含む入力オブジェクト
   * @returns 有効なUserModelまたはエラーを含むResult
   */
  fromObject: (input: UserModelInput): UserModel => {
    const validation = userModelSchema.safeParse(input);
    if (!validation.success) {
      throw new UserValidationError(validation.error.message);
    }
    return validation.data;
  },

  /**
   * 自動生成IDで新しいUserModelを作成
   *
   * @param input - ID以外のユーザーデータ（IDは自動生成される）
   * @returns 生成されたIDを持つ新しいUserModelまたはエラーを含むResult
   */
  create: (input: Omit<UserModelInput, "id">): UserModel => {
    const userData = { ...input, id: crypto.randomUUID() };
    return UserModel.fromObject(userData);
  },
};
