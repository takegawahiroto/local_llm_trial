import { createLogger, type TransactionManager } from "@pkshatechnology/ags-swe-shared";
import type { LRUCache } from "lru-cache";
import { z } from "zod";
import { argon2PasswordHasher } from "./infra/password-hasher-argon2.js";
import {
  type AuthResult,
  type BasicAuthInfoRepository,
  type PasswordHasher,
  type PasswordPolicy,
  type UserAuthInfo,
  userAuthInfoSchema,
} from "./types.js";

const logger = createLogger("BasicAuthService");

/** Basic認証を管理するサービスクラス */
export class BasicAuthService {
  private transactionManager: TransactionManager;
  private repository: BasicAuthInfoRepository;
  private hasher: PasswordHasher;
  private policy?: PasswordPolicy;
  public cache?: LRUCache<string, UserAuthInfo>;

  constructor(deps: {
    transactionManager: TransactionManager;
    repository: BasicAuthInfoRepository;
    hasher?: PasswordHasher;
    policy?: PasswordPolicy;
    cache?: LRUCache<string, UserAuthInfo>;
  }) {
    this.transactionManager = deps.transactionManager;
    this.repository = deps.repository;
    this.hasher = deps.hasher ?? argon2PasswordHasher;
    this.policy = deps.policy;
    this.cache = deps.cache;
  }

  async authenticate(username: string, password: string): Promise<AuthResult> {
    try {
      // キャッシュから認証情報を検索
      let authInfo: UserAuthInfo | null = null;
      if (this.cache) {
        authInfo = this.cache.get(username) ?? null;
      }

      // キャッシュミス時もしくはキャッシュ無効化時: データベースから取得
      if (!authInfo) {
        authInfo = await this.transactionManager.executeInTx(async (tx) => {
          const dbAuthInfo = await this.repository.getUserAuthInfoByUsername(tx, username);

          if (!dbAuthInfo) {
            return null; // ユーザーが存在しない場合はnullを返す
          }
          return dbAuthInfo;
        });
      }
      if (!authInfo) {
        logger.trace(`User not found: ${username}`);
        return {
          isAuthenticated: false,
        };
      }

      // パスワード検証
      const isPasswordValid = await this.hasher.verify(
        authInfo.hashedPassword,
        authInfo.salt,
        password,
      );
      if (!isPasswordValid) {
        logger.trace(`Invalid password for user: ${username}`);
        return {
          isAuthenticated: false,
        };
      }

      // 認証成功時: キャッシュに保存
      if (this.cache) {
        this.cache.set(username, authInfo);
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
  }

  async register(userId: string, username: string, password: string): Promise<void> {
    // パスワードポリシーの検証
    if (!(await this.policy?.verify(password))) {
      throw new Error(`Password does not meet policy requirements: ${this.policy?.description}`);
    }

    const { hashedPassword, salt } = await this.hasher.hashPassword(password);
    const userAuthInfo = userAuthInfoSchema.parse({
      userId,
      username,
      hashedPassword,
      salt,
    } satisfies UserAuthInfo);

    await this.transactionManager.executeInTx(async (tx) => {
      // ユーザー認証情報をリポジトリに保存
      await this.repository.saveUserAuthInfo(tx, userAuthInfo);

      // キャッシュをクリア
      if (this.cache) {
        this.cache.delete(username);
      }
    });
  }

  async deleteUserAuthInfo(username: string): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        await this.repository.deleteUserAuthInfoByUsername(tx, username);

        if (this.cache) {
          this.cache.delete(username);
        }
      });
    } catch (error) {
      logger.error(`Error during user deletion:`, { error });
      throw error;
    }
  }
}

// usecase style functions

/** ユーザー認証の入力Zodスキーマ */
export const AuthenticateUserInputSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

/** ユーザー認証の入力型 */
export type AuthenticateUserInput = z.infer<typeof AuthenticateUserInputSchema>;

/** ユーザー認証を行うユースケース */
export const authenticateUser = async ({
  input,
  basicAuthService,
}: {
  input: AuthenticateUserInput;
  basicAuthService: BasicAuthService;
}): Promise<AuthResult> => {
  const { username, password } = AuthenticateUserInputSchema.parse(input);
  return await basicAuthService.authenticate(username, password);
};

/** ユーザー認証情報登録の入力Zodスキーマ */
export const RegisterUserAuthInfoInputSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

/** ユーザー認証情報登録の入力型 */
export type RegisterUserAuthInfoInput = z.infer<typeof RegisterUserAuthInfoInputSchema>;

/** ユーザー認証情報を登録するユースケース */
export const registerUserAuthInfo = async ({
  input,
  basicAuthService,
}: {
  input: RegisterUserAuthInfoInput;
  basicAuthService: BasicAuthService;
}): Promise<void> => {
  const { userId, username, password } = RegisterUserAuthInfoInputSchema.parse(input);
  await basicAuthService.register(userId, username, password);
};

/** ユーザー認証情報削除の入力Zodスキーマ */
export const DeleteUserAuthInfoInputSchema = z.object({
  username: z.string().min(1, "Username is required"),
});
/** ユーザー認証情報削除の入力型 */
export type DeleteUserAuthInfoInput = z.infer<typeof DeleteUserAuthInfoInputSchema>;

/** ユーザー認証情報を削除するユースケース */
export const deleteUserAuthInfo = async ({
  input,
  basicAuthService,
}: {
  input: DeleteUserAuthInfoInput;
  basicAuthService: BasicAuthService;
}): Promise<void> => {
  const { username } = DeleteUserAuthInfoInputSchema.parse(input);
  await basicAuthService.deleteUserAuthInfo(username);
};
