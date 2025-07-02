import { createLogger, type TransactionManager } from "@repo/shared";
import type { LRUCache } from "lru-cache";
import { z } from "zod";
import { type PasswordPolicy, UserAuthInfo } from "../domain/model.js";
import type { BasicAuthInfoRepository } from "../domain/repository.js";

const logger = createLogger("BasicAuthUseCase");

export type AuthResult =
  | {
      /** 認証成功/失敗フラグ */
      isAuthenticated: true;

      /** 認証されたユーザーid */
      userId: string;

      /** 認証されたユーザー名 */
      username: string;
    }
  | {
      /** 認証成功/失敗フラグ */
      isAuthenticated: false;
    };

export interface PasswordHasher {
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
}

/**
 * ユーザー認証用入力データのzodスキーマ
 */
export const AuthenticateUserInputSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

/**
 * ユーザー認証用入力データ
 */
export type AuthenticateUserInput = z.infer<typeof AuthenticateUserInputSchema>;

export const authenticateUser = async ({
  input,
  transactionManager,
  basicAuthInfoRepository,
  passwordHasher,
  passwordCache,
}: {
  input: AuthenticateUserInput;
  transactionManager: TransactionManager;
  basicAuthInfoRepository: BasicAuthInfoRepository;
  passwordHasher: PasswordHasher;
  passwordCache?: LRUCache<string, UserAuthInfo>;
}): Promise<AuthResult> => {
  try {
    const validatedInput = AuthenticateUserInputSchema.parse(input);
    const { username, password } = validatedInput;

    // キャッシュから認証情報を検索
    let authInfo: UserAuthInfo | null = null;
    if (passwordCache) {
      authInfo = passwordCache.get(username) ?? null;
    }

    // キャッシュミス時もしくはキャッシュ無効化時: データベースから取得
    if (!authInfo) {
      authInfo = await transactionManager.executeInTx(async (tx) => {
        const dbAuthInfo = await basicAuthInfoRepository.getUserAuthInfoByUsername(tx, username);

        if (!dbAuthInfo) {
          return null; // ユーザーが存在しない場合はnullを返す
        }
        return dbAuthInfo;
      });
    }
    if (!authInfo) {
      return {
        isAuthenticated: false,
      };
    }

    // パスワード検証
    const isPasswordValid = await passwordHasher.verify(
      authInfo.hashedPassword,
      authInfo.salt,
      password,
    );
    if (!isPasswordValid) {
      return {
        isAuthenticated: false,
      };
    }

    // 認証成功時: キャッシュに保存
    if (passwordCache) {
      passwordCache.set(username, authInfo);
    }

    return {
      isAuthenticated: true,
      userId: authInfo.userId,
      username: authInfo.username,
    };
  } catch (error) {
    logger.error(`Error during user authentication:`, { error });
    return {
      isAuthenticated: false,
    };
  }
};

/**
 * ユーザー登録用入力データのzodスキーマ
 */
export const RegisterUserAuthInfoInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

/**
 * ユーザー登録用入力データ
 */
export type RegisterUserAuthInfoInput = z.infer<typeof RegisterUserAuthInfoInputSchema>;

export const registerUserAuthInfo = async ({
  input,
  transactionManager,
  basicAuthInfoRepository,
  passwordPolicy,
  passwordHasher,
  cache,
}: {
  input: RegisterUserAuthInfoInput;
  transactionManager: TransactionManager;
  basicAuthInfoRepository: BasicAuthInfoRepository;
  passwordPolicy: PasswordPolicy;
  passwordHasher: PasswordHasher;
  cache?: LRUCache<string, UserAuthInfo>;
}): Promise<void> => {
  const validatedInput = RegisterUserAuthInfoInputSchema.parse(input);
  const { userId, username, password } = validatedInput;

  const userAuthInfo = await UserAuthInfo.create({
    userId,
    username,
    password,
    passwordPolicy: passwordPolicy,
    hasher: (password) => passwordHasher.hashPassword(password),
  });
  await transactionManager.executeInTx(async (tx) => {
    // ユーザー認証情報をリポジトリに保存
    await basicAuthInfoRepository.saveUserAuthInfo(tx, userAuthInfo);

    // キャッシュをクリア
    if (cache) {
      cache.delete(username);
    }
  });
};
