import { LRUCache } from "lru-cache";

import type { TransactionManager } from "../../";

import { type BasicAuthInfoRepository, UserAuthInfo } from "../domain";
import type { PasswordPolicy } from "../domain/model";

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

export interface BasicAuthUseCase {
  /**
   * ユーザー認証（Basic認証）
   *
   * @param username - ユーザー名
   * @param password - パスワード
   * @returns 認証結果
   */
  authenticateUser: (username: string, password: string) => Promise<AuthResult>;

  /**
   * ユーザー認証情報を登録
   */
  registerUserAuthInfo: (userId: string, username: string, password: string) => Promise<void>;
}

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

const defaultPasswordPolicy: PasswordPolicy = {
  verify: async (password: string) => password.length >= 8,
  description: "パスワードは8文字以上である必要があります",
};

const defaultPasswordHasher: PasswordHasher = {
  hashPassword: async (password: string) => {
    const argon2 = await import("argon2");
    const hashedPassword = await argon2.hash(password);
    return { hashedPassword, salt: "" };
  },

  verify: async (hashedPassword: string, _salt: string, password: string) => {
    const argon2 = await import("argon2");
    return await argon2.verify(hashedPassword, password);
  },
};

export interface BasicAuthUseCaseDeps {
  transactionManager: TransactionManager;
  basicAuthInfoRepo: BasicAuthInfoRepository;
  passwordPolicy?: PasswordPolicy;
  passwordHasher?: PasswordHasher;
  config?: {
    enableCache?: boolean; // キャッシュを有効にするかどうか
    cacheTtl?: number; // キャッシュのTTL（ミリ秒）
    cacheMaxSize?: number; // キャッシュの最大サイズ
  };
}

export class BasicAuthUseCaseImpl implements BasicAuthUseCase {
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
    this.passwordHasher = deps.passwordHasher ?? defaultPasswordHasher;
    this.passwordPolicy = deps.passwordPolicy ?? defaultPasswordPolicy;

    this.cacheEnabled = deps.config?.enableCache ?? false;
    this.cache = new LRUCache<string, UserAuthInfo>({
      max: deps.config?.cacheMaxSize ?? 1000, // デフォルトは1000件
      ttl: deps.config?.cacheTtl ?? 15 * 60 * 1000, // デフォルトは15分
    });
  }

  async authenticateUser(username: string, password: string): Promise<AuthResult> {
    try {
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
        password,
        authInfo.salt,
        authInfo.hashedPassword,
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
      console.error("Authentication error:", error);
      return {
        isAuthenticated: false,
      };
    }
  }

  async registerUserAuthInfo(userId: string, username: string, password: string): Promise<void> {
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
