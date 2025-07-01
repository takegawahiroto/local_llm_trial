import { createLogger, type TransactionManager } from "@repo/shared";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import { type PasswordPolicy, UserAuthInfo } from "../domain/model.js";
import type { BasicAuthInfoRepository } from "../domain/repository.js";

const logger = createLogger("BasicAuthUseCase");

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

export interface BasicAuthUseCaseDeps {
  transactionManager: TransactionManager;
  basicAuthInfoRepo: BasicAuthInfoRepository;
  passwordPolicy: PasswordPolicy;
  passwordHasher: PasswordHasher;
  config?: {
    enableCache?: boolean; // キャッシュを有効にするかどうか
    cacheTtl?: number; // キャッシュのTTL（ミリ秒）
    cacheMaxSize?: number; // キャッシュの最大サイズ
  };
}

export class BasicAuthUseCase {
  private readonly txManager: TransactionManager;
  private readonly passwordPolicy: PasswordPolicy;
  private readonly passwordHasher: PasswordHasher;
  private readonly basicAuthInfoRepo: BasicAuthInfoRepository;
  private readonly cacheEnabled: boolean;
  private readonly cache: LRUCache<string, UserAuthInfo>;

  /**
   * コンストラクタ
   *
   * ユースケースの実行に必要な依存関係を受け取り、
   * インスタンスを初期化します。
   *
   * @param basicAuthRepo - ユーザー認証情報リポジトリ
   */
  constructor(deps: BasicAuthUseCaseDeps) {
    this.txManager = deps.transactionManager;
    this.basicAuthInfoRepo = deps.basicAuthInfoRepo;
    this.passwordHasher = deps.passwordHasher;
    this.passwordPolicy = deps.passwordPolicy;

    this.cacheEnabled = deps.config?.enableCache ?? false;
    this.cache = new LRUCache<string, UserAuthInfo>({
      max: deps.config?.cacheMaxSize ?? 1000, // デフォルトは1000件
      ttl: deps.config?.cacheTtl ?? 15 * 60 * 1000, // デフォルトは15分
    });
  }

  async authenticateUser(input: AuthenticateUserInput): Promise<AuthResult> {
    try {
      const validatedInput = AuthenticateUserInputSchema.parse(input);
      const { username, password } = validatedInput;

      // キャッシュから認証情報を検索
      let authInfo: UserAuthInfo | null = null;
      if (this.cacheEnabled) {
        authInfo = this.cache.get(username) ?? null;
      }

      // キャッシュミス時もしくはキャッシュ無効化時: データベースから取得
      if (!authInfo) {
        authInfo = await this.txManager.executeInTx(async (tx) => {
          const dbAuthInfo = await this.basicAuthInfoRepo.getUserAuthInfoByUsername(tx, username);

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
      const isPasswordValid = await this.passwordHasher.verify(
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
      if (this.cacheEnabled) {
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

  async registerUserAuthInfo(input: RegisterUserAuthInfoInput): Promise<void> {
    const validatedInput = RegisterUserAuthInfoInputSchema.parse(input);
    const { userId, username, password } = validatedInput;

    const userAuthInfo = await UserAuthInfo.create({
      userId,
      username,
      password,
      passwordPolicy: this.passwordPolicy,
      hasher: (password) => this.passwordHasher.hashPassword(password),
    });
    await this.txManager.executeInTx(async (tx) => {
      // ユーザー認証情報をリポジトリに保存
      await this.basicAuthInfoRepo.saveUserAuthInfo(tx, userAuthInfo);

      // キャッシュをクリア
      if (this.cacheEnabled) {
        this.cache.delete(username);
      }
    });
  }
}
