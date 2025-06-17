import { throwIfCustomError, type TransactionManager } from "@core/shared";
import { type UserId, UserModel, type UserModelInput } from "../domain/model";
import type { UserRepository } from "../domain/repository";
import { UserAlreadyExistsError } from "../errors";

/**
 * ユーザープロファイル
 */
export type UserProfile = Omit<UserModelInput, never>;

/**
 * 認証結果
 */
export type AuthResult = {
  /** 認証成功/失敗フラグ */
  isAuthenticated: boolean;
  /** 認証されたユーザーID（認証成功時のみ） */
  userId?: UserId;
  /** エラーコード（認証失敗時のみ） */
  errorCode?: "INVALID_CREDENTIALS" | "INTERNAL_ERROR";
};

/**
 * アクセス制御の対象となるリソース
 */
export type Resource = {
  /** リソースの一意識別子 */
  id: string;
  /** リソースのタイプ（例: "document", "project", "user"） */
  type: string;
};

/**
 * 認可ユースケースインターフェース
 *
 * 他のコンテキストに公開を行う
 */
export interface UserUseCase {
  /**
   * 全ユーザーのIDリストを取得
   *
   * @returns ユーザーIDの配列
   */
  listUsers: () => Promise<UserId[]>;

  /**
   * 指定されたIDのユーザー情報を取得
   *
   * ユーザーが存在しない場合はnullを返す。
   *
   * @param userId - 取得するユーザーのID
   * @returns UserProfileまたはnull
   */
  getUser: (userId: UserId) => Promise<UserProfile | null>;

  /**
   * 指定されたIDのユーザーを削除
   *
   * @param userId - 削除するユーザーのID
   * @returns 削除成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  deleteUser: (userId: UserId) => Promise<void>;

  /**
   * 新しいユーザーを作成
   *
   * @param profile - 作成するユーザーのプロファイル情報（IDは自動生成）
   * @returns 作成されたユーザーのIDまたはエラーを含むPromise<Result>
   */
  createUser: (profile: Omit<UserProfile, "id">) => Promise<UserId>;

  /**
   * 既存ユーザーの情報を更新
   *
   * @param profile - 更新するユーザーのプロファイル情報
   * @returns 更新成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  updateUser: (profile: UserProfile) => Promise<void>;

  /**
   * ユーザー認証（Basic認証）
   *
   * @param username - ユーザー名
   * @param password - パスワード
   * @returns 認証結果
   */
  authenticateUser: (username: string, password: string) => Promise<AuthResult>;
}

/**
 * ユーザー認証情報
 */
export type UserAuthInfo = {
  userId: UserId;
  hashedPassword: string;
};

/**
 * ユーザー認証サービスインターフェース
 */
export interface UserAuthService {
  /**
   * ユーザー認証を実行
   * キャッシュチェック、パスワード検証、キャッシュ更新を行う
   */
  authenticate: (
    username: string,
    password: string,
    getUserAuthInfo: (username: string) => Promise<UserAuthInfo | null>
  ) => Promise<AuthResult>;
}

/**
 * ユーザー管理ユースケース実装クラス
 */
export class UserUseCaseImpl implements UserUseCase {
  /** ユーザーデータアクセス用リポジトリ */
  private readonly userRepo: UserRepository;
  /** トランザクション管理インスタンス */
  private readonly transactionManager: TransactionManager;
  /** ユーザー認証サービス */
  private readonly userAuthService: UserAuthService;

  /**
   * コンストラクタ
   *
   * ユースケースの実行に必要な依存関係を受け取り、
   * インスタンスを初期化します。
   *
   * @param transactionManager - トランザクション管理インスタンス
   * @param userRepo - ユーザーリポジトリインスタンス
   * @param userAuthService - ユーザー認証サービス
   */
  constructor(
    transactionManager: TransactionManager,
    userRepo: UserRepository,
    userAuthService: UserAuthService
  ) {
    this.transactionManager = transactionManager;
    this.userRepo = userRepo;
    this.userAuthService = userAuthService;
  }

  async listUsers(): Promise<UserId[]> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.userRepo.listUsers(tx);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to list users", { cause: error });
    }
  }

  async getUser(userId: UserId): Promise<UserProfile | null> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.getUserById(tx, userId);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to get user", { cause: error });
    }
  }

  async createUser(userProfile: Omit<UserProfile, "id">): Promise<UserId> {
    try {
      const user = UserModel.create(userProfile);

      await this.transactionManager.executeInTx(async (tx) => {
        const u = await this.userRepo.getUserById(tx, user.id);
        if (u) {
          throw new UserAlreadyExistsError(`User already exists: ${user.id}`);
        }
        return this.userRepo.saveUser(tx, user);
      });

      return user.id;
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to create user", { cause: error });
    }
  }

  async updateUser(userProfile: UserProfile): Promise<void> {
    try {
      const user = UserModel.fromObject(userProfile);

      await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.saveUser(tx, user);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to update user", { cause: error });
    }
  }

  async deleteUser(userId: UserId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.deleteUser(tx, userId);
      });
    } catch (error) {
      throwIfCustomError(error);
      throw new Error("Failed to delete user", { cause: error });
    }
  }

  async authenticateUser(username: string, password: string): Promise<AuthResult> {
    try {
      const getUserAuthInfo = async (username: string): Promise<UserAuthInfo | null> => {
        return await this.transactionManager.executeInTx(async (tx) => {
          return await this.userRepo.getUserAuthInfoByUsername(tx, username);
        });
      };

      return await this.userAuthService.authenticate(username, password, getUserAuthInfo);
    } catch (error) {
      throwIfCustomError(error);
      return {
        isAuthenticated: false,
        errorCode: "INTERNAL_ERROR"
      };
    }
  }
}
