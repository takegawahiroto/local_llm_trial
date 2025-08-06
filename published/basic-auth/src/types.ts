import type { TransactionHandle } from "@pkshatechnology/ags-swe-shared";
import { z } from "zod";

/** 認証結果を表すZodスキーマ */
export const authResultSchema = z.union([
  z.object({
    isAuthenticated: z.literal(true).describe("認証成功"),
    userId: z.string().describe("認証されたユーザーID"),
    username: z.string().describe("認証されたユーザー名"),
  }),
  z.object({
    isAuthenticated: z.literal(false).describe("認証失敗"),
  }),
]);

/** 認証結果の型 */
export type AuthResult = z.infer<typeof authResultSchema>;

/** ユーザー認証情報を表すZodスキーマ */
export const userAuthInfoSchema = z.object({
  userId: z.string().describe("ユーザーID"),
  username: z.string().describe("ユーザー名"),
  hashedPassword: z.string().describe("ハッシュ化されたパスワード"),
  salt: z.string().describe("ソルト"),
});

/** ユーザー認証情報の型 */
export type UserAuthInfo = z.infer<typeof userAuthInfoSchema>;

/** パスワードポリシー関数の型 */
export type PasswordPolicy = {
  /**
   * パスワードのポリシーを検証
   *
   * @param password - 検証するパスワード
   * @returns ポリシーに合致するかどうかのPromise
   */
  verify: (password: string) => Promise<boolean>;
  /**
   * ポリシーの説明
   */
  description: string;
};

export type PasswordHasher = {
  /**
   * パスワードをハッシュ化
   *
   * @param password - ハッシュ化するパスワード
   * @returns ハッシュ化されたパスワードのPromise
   */
  hashPassword: (password: string) => Promise<{ hashedPassword: string; salt: string }>;

  /**
   * パスワードを検証
   *
   * @param hashedPassword - ハッシュ化されたパスワード
   * @param salt - ソルト
   * @param password - 検証するパスワード
   * @returns パスワードが一致するかどうかのPromise
   */
  verify: (hashedPassword: string, salt: string, password: string) => Promise<boolean>;
};

export interface BasicAuthInfoRepository {
  /**
   * ユーザー名で認証情報を取得
   *
   * @param username - ユーザー名
   * @returns 認証情報またはnull
   */
  getUserAuthInfoByUsername: (
    tx: TransactionHandle,
    username: string,
  ) => Promise<UserAuthInfo | null>;

  /**
   * ユーザー認証情報を保存
   *
   * @param userAuthInfo - 保存するユーザー認証情報
   */
  saveUserAuthInfo: (tx: TransactionHandle, userAuthInfo: UserAuthInfo) => Promise<void>;

  /**
   * ユーザー名で認証情報を削除
   *
   * @param username - ユーザー名
   */
  deleteUserAuthInfoByUsername: (tx: TransactionHandle, username: string) => Promise<void>;
}
