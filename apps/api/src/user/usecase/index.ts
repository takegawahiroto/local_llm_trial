import { type TransactionManager, defineCustomError } from "../../shared";
import { UserDomainError } from "../domain/error";
import { type UserId, UserModel } from "../domain/model";
import type { UserRepository } from "../domain/repository";

/**
 * ユースケースエラー
 */
export const UserUseCaseError = defineCustomError("UserUseCaseError", {
  UserNotFound: true,
  UserAlreadyExists: true,
  ValidationError: true,
  PermissionDenied: true,
  DatabaseError: true,
  InternalError: true,
} as const);

export type UserUseCaseError = InstanceType<typeof UserUseCaseError>;

/**
 * リソースアクセス権限
 */
export type ResourceAccess = {
  /** 読み取り権限の有無 */
  canRead: boolean;
  /** 書き込み権限の有無 */
  canWrite: boolean;
};

/**
 * ユーザープロファイル
 */
export type UserProfile = {
  /** ユーザーの一意識別子 */
  id: UserId;
  /** ユーザーのロール一覧 */
  roles: string[];
  /** ユーザーの表示名（オプション） */
  name?: string;
  /** ユーザーの所属部署（オプション） */
  department?: string;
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
}

/**
 * ユーザー管理ユースケース実装クラス
 */
export class UserUseCaseImpl implements UserUseCase {
  /** ユーザーデータアクセス用リポジトリ */
  private readonly userRepo: UserRepository;
  /** トランザクション管理インスタンス */
  private readonly transactionManager: TransactionManager;

  /**
   * コンストラクタ
   *
   * ユースケースの実行に必要な依存関係を受け取り、
   * インスタンスを初期化します。
   *
   * @param transactionManager - トランザクション管理インスタンス
   * @param userRepo - ユーザーリポジトリインスタンス
   * @param permissionRepo - 権限リポジトリインスタンス
   * @param defaultPermissionPolicy - デフォルト権限ポリシー関数
   */
  constructor(transactionManager: TransactionManager, userRepo: UserRepository) {
    this.transactionManager = transactionManager;
    this.userRepo = userRepo;
  }

  /**
   * ドメインエラーをユースケースエラーに変換
   */
  private mapError(err: unknown): UserUseCaseError {
    if (err instanceof UserDomainError) {
      switch (err.code) {
        case UserDomainError.codes.DatabaseError:
          return new UserUseCaseError(
            "Database operation failed",
            UserUseCaseError.codes.DatabaseError,
            { cause: err },
          );
        case UserDomainError.codes.UserNotFound:
          return new UserUseCaseError("User not found", UserUseCaseError.codes.UserNotFound, {
            cause: err,
          });
        case UserDomainError.codes.ModelValidationError:
          return new UserUseCaseError(
            "Invalid user data provided",
            UserUseCaseError.codes.ValidationError,
            { cause: err },
          );
        default:
          return new UserUseCaseError(
            "Domain error occurred",
            UserUseCaseError.codes.InternalError,
            { cause: err },
          );
      }
    }
    return new UserUseCaseError(
      "An unexpected error occurred",
      UserUseCaseError.codes.InternalError,
      { cause: err },
    );
  }

  async listUsers(): Promise<UserId[]> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return await this.userRepo.listUsers(tx);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async getUser(userId: UserId): Promise<UserProfile | null> {
    try {
      return await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.getUserById(tx, userId);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async createUser(userProfile: Omit<UserProfile, "id">): Promise<UserId> {
    try {
      const user = UserModel.create(userProfile);

      await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.saveUser(tx, user);
      });

      return user.id;
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async updateUser(userProfile: UserProfile): Promise<void> {
    try {
      const user = UserModel.fromObject(userProfile);

      await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.saveUser(tx, user);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async deleteUser(userId: UserId): Promise<void> {
    try {
      await this.transactionManager.executeInTx(async (tx) => {
        return this.userRepo.deleteUser(tx, userId);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }
}
