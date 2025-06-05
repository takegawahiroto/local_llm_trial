import { type TransactionManager, defineCustomError } from "../../shared";
import { type UserId, UserModel } from "../domain/model";
import type { UserRepository } from "../domain/repository";

/**
 * ユースケースエラー
 */
export const UserUseCaseError = defineCustomError("AuthzUseCaseError", {
  UserNotFound: true,
} as const);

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
  /** ユーザーのロール一覧（オプション） */
  roles?: string[];
  /** ユーザーの表示名（オプション） */
  name?: string;
  /** ユーザーの所属部署（オプション） */
  depertment?: string;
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

  async listUsers(): Promise<UserId[]> {
    return this.transactionManager.executeInTx(async (tx) => {
      return await this.userRepo.listUsers(tx);
    });
  }

  async getUser(userId: UserId): Promise<UserProfile | null> {
    const user = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.getUserById(tx, userId);
    });
    return user;
  }

  async createUser(userProfile: Omit<UserProfile, "id">): Promise<UserId> {
    const user = UserModel.create(userProfile);

    await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.saveUser(tx, user);
    });

    return user.id;
  }

  async updateUser(userProfile: UserProfile): Promise<void> {
    const user = UserModel.fromObject(userProfile);

    return await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.saveUser(tx, user);
    });
  }

  async deleteUser(userId: UserId): Promise<void> {
    return await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.deleteUser(tx, userId);
    });
  }
}
