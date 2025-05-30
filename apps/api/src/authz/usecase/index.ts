import type { TransactionManager } from "../../shared/transaction/types";
import {
  type ResourcePermissionDefaultPolicy,
  ResourceModel,
  ResourcePermissionModel,
  type UserId,
  UserModel,
} from "../domain/model";
import type { PermissionRepository, UserRepository } from "../domain/repository";
import { defineCustomError } from "../../shared/error";

export const AuthzUseCaseError = defineCustomError("AuthzUseCaseError", {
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
export interface AuthorizationUseCase {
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
   * 指定されたリソースに対するユーザーのアクセス権限を確認
   *
   * @param userId - 権限を確認するユーザーのID
   * @param resources - 権限を確認するリソースのマップ（キー: リソース識別子、値: Resource）
   * @returns リソース識別子をキーとしたアクセス権限マップ
   */
  canAccess(
    userId: UserId,
    resources: Record<string, Resource>,
  ): Promise<Record<string, ResourceAccess>>;

  /**
   * ユーザーのリソース権限を更新
   *
   * @param userId - 権限を更新するユーザーのID
   * @param resource - 権限を更新するリソース
   * @param access - 更新する権限設定（部分的な更新が可能）
   * @returns 更新成功時はundefined
   */
  updatePermission: (
    userId: UserId,
    resource: Resource,
    access: Partial<ResourceAccess>,
  ) => Promise<void>;
}

/**
 * 認可ユースケース実装クラス
 */
export class AuthorizationUseCaseImpl implements AuthorizationUseCase {
  /** ユーザーデータアクセス用リポジトリ */
  private readonly userRepo: UserRepository;
  /** 権限データアクセス用リポジトリ */
  private readonly permissionRepo: PermissionRepository;
  /** デフォルト権限ポリシー関数 */
  private readonly defaultPermissionPolicy: ResourcePermissionDefaultPolicy;
  /** トランザクション管理インスタンス */
  private readonly transactionManager: TransactionManager;

  /**
   * AuthorizationUseCaseImplのコンストラクタ
   *
   * 認可ユースケースの実行に必要な依存関係を受け取り、
   * インスタンスを初期化します。
   *
   * @param transactionManager - トランザクション管理インスタンス
   * @param userRepo - ユーザーリポジトリインスタンス
   * @param permissionRepo - 権限リポジトリインスタンス
   * @param defaultPermissionPolicy - デフォルト権限ポリシー関数
   */
  constructor(
    transactionManager: TransactionManager,
    userRepo: UserRepository,
    permissionRepo: PermissionRepository,
    defaultPermissionPolicy: ResourcePermissionDefaultPolicy,
  ) {
    this.transactionManager = transactionManager;
    this.userRepo = userRepo;
    this.permissionRepo = permissionRepo;
    this.defaultPermissionPolicy = defaultPermissionPolicy;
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

  async canAccess(
    userId: UserId,
    resources: Record<string, Resource>,
  ): Promise<Record<string, ResourceAccess>> {
    const resourceModels: Record<string, ResourceModel> = {};
    for (const [key, res] of Object.entries(resources)) {
      resourceModels[key] = ResourceModel.fromObject(res);
    }

    const { user, permissions } = await this.transactionManager.executeInTx(async (tx) => {
      const permissions = await this.permissionRepo.getPermissions(tx, userId, resourceModels);
      const user = await this.userRepo.getUserById(tx, userId);
      return { user, permissions };
    });

    if (user === null) {
      throw new AuthzUseCaseError(`User with ID ${userId} not found`, "UserNotFound");
    }

    const accesses: Record<string, ResourceAccess> = {};
    for (const [key, res] of Object.entries(resourceModels)) {
      const permission = permissions ? permissions[key] : null;
      accesses[key] = ResourcePermissionModel.canAccess(
        user,
        res,
        permission,
        this.defaultPermissionPolicy,
      );
    }
    return accesses;
  }

  async updatePermission(
    userId: UserId,
    resource: Resource,
    access: { canRead?: boolean; canWrite?: boolean },
  ): Promise<void> {
    const resourceModel = ResourceModel.fromObject(resource);

    return this.transactionManager.executeInTx(async (tx) => {
      const permissions = await this.permissionRepo.getPermissions(tx, userId, {
        [resource.id]: resourceModel,
      });

      const updatedPermission = ResourcePermissionModel.update(
        permissions ? permissions[resource.id] : null,
        access,
      );

      return await this.permissionRepo.savePermission(tx, updatedPermission);
    });
  }
}
