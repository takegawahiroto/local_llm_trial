import * as argon2 from "argon2";
import { LRUCache } from "lru-cache";
import type { UserAuthService, AuthResult, UserAuthInfo } from "../usecase";
import type { UserId } from "../domain/model";

/**
 * キャッシュされるユーザー認証情報
 */
type CachedAuthInfo = {
  userId: UserId;
  hashedPassword: string;
};

/**
 * ユーザー認証サービス実装クラス
 * argon2によるパスワードハッシュ化とlru-cacheによるキャッシュ機能を提供
 */
export class UserAuthServiceImpl implements UserAuthService {
  private readonly cache: LRUCache<string, CachedAuthInfo>;

  constructor() {
    this.cache = new LRUCache<string, CachedAuthInfo>({
      max: 1000,
      ttl: 15 * 60 * 1000, // 15分
    });
  }

  async authenticate(
    username: string,
    password: string,
    getUserAuthInfo: (username: string) => Promise<UserAuthInfo | null>,
  ): Promise<AuthResult> {
    try {
      // 入力値バリデーション
      if (!username || username.length === 0) {
        return {
          isAuthenticated: false,
          errorCode: "INVALID_CREDENTIALS",
        };
      }

      if (!password || password.length === 0) {
        return {
          isAuthenticated: false,
          errorCode: "INVALID_CREDENTIALS",
        };
      }

      // キャッシュから認証情報を検索
      let authInfo = this.cache.get(username);

      // キャッシュミス時: データベースから取得
      if (!authInfo) {
        const dbAuthInfo = await getUserAuthInfo(username);
        if (!dbAuthInfo) {
          return {
            isAuthenticated: false,
            errorCode: "INVALID_CREDENTIALS",
          };
        }
        authInfo = dbAuthInfo;
      }

      // パスワード検証
      const isPasswordValid = await argon2.verify(authInfo.hashedPassword, password);
      if (!isPasswordValid) {
        return {
          isAuthenticated: false,
          errorCode: "INVALID_CREDENTIALS",
        };
      }

      // 認証成功時: キャッシュに保存
      this.cache.set(username, authInfo);

      return {
        isAuthenticated: true,
        userId: authInfo.userId,
      };
    } catch (error) {
      console.error("Authentication error:", error);
      return {
        isAuthenticated: false,
        errorCode: "INTERNAL_ERROR",
      };
    }
  }

  /**
   * パスワードをハッシュ化
   * ユーザー作成時などに使用
   */
  async hashPassword(password: string): Promise<string> {
    return await argon2.hash(password);
  }
}
