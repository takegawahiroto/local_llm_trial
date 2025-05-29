import { Result } from "../../shared/result";
import type { TransactionManager } from "../../shared/transaction/types";
import {
  type ResourcePermissionDefaultPolicy,
  ResourceModel,
  ResourcePermissionModel,
  type UserId,
  UserModel,
} from "../domain/model";
import type { PermissionRepository, UserRepository } from "../domain/repository";

/**
 * 認可ユースケースエラー型
 * 
 * 認可ユースケース操作で発生する可能性のあるエラーの種類を定義します。
 * エラーの種類に応じて適切なエラーハンドリングとユーザーフィードバックを
 * 提供するために使用されます。
 */
export type AuthzUserCaseError =
  /** 入力データの検証エラー（不正な形式、必須フィールドの欠如等） */
  | { type: "InvalidInput"; message: string }
  /** リポジトリ層でのデータアクセスエラー（データベース接続エラー等） */
  | { type: "RepositoryError"; message: string };

/**
 * リソースアクセス権限
 * 
 * 特定のリソースに対するユーザーのアクセス権限を表します。
 * 読み取りと書き込みの権限を個別に管理することで、
 * 細かい粒度でのアクセス制御を実現します。
 */
export type ResourceAccess = {
  /** 読み取り権限の有無 */
  canRead: boolean;
  /** 書き込み権限の有無 */
  canWrite: boolean;
};

/**
 * ユーザープロファイル
 * 
 * ユーザーの基本情報と属性を表します。認可システムでの
 * ユーザー管理とアクセス制御の判定に使用されます。
 * ロール情報は将来的な拡張のために含まれています。
 */
export type UserProfile = {
  /** ユーザーの一意識別子 */
  id: UserId;
  /** ユーザーのロール一覧（オプション、将来の拡張用） */
  roles?: string[];
  /** ユーザーの表示名（オプション） */
  name?: string;
  /** ユーザーの所属部署（オプション） */
  depertment?: string;
};

/**
 * リソース
 * 
 * アクセス制御の対象となるリソースを表します。
 * タイプとIDの組み合わせにより、システム内の様々な
 * リソース（ファイル、データベースレコード等）を統一的に扱います。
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
 * 認可システムのビジネスロジックを定義するインターフェースです。
 * ユーザー管理とリソースアクセス制御の機能を提供し、
 * プレゼンテーション層とドメイン層の間の橋渡しを行います。
 */
export interface AuthorizationUseCase {
  /**
   * 全ユーザーのIDリストを取得
   * 
   * システムに登録されているすべてのユーザーのIDを取得します。
   * 管理者機能やユーザー一覧表示で使用されます。
   * 
   * @returns ユーザーIDの配列またはエラーを含むPromise<Result>
   */
  listUsers: () => Promise<Result<UserId[], AuthzUserCaseError>>;

  /**
   * 指定されたIDのユーザー情報を取得
   * 
   * ユーザーIDを指定して、対応するユーザープロファイルを取得します。
   * 指定されたIDのユーザーが存在しない場合はnullを返します。
   * 
   * @param userId - 取得するユーザーのID
   * @returns UserProfileまたはnull、またはエラーを含むPromise<Result>
   */
  getUser: (userId: UserId) => Promise<Result<UserProfile | null, AuthzUserCaseError>>;

  /**
   * 指定されたIDのユーザーを削除
   * 
   * ユーザーIDを指定して、対応するユーザーをシステムから削除します。
   * 削除されたユーザーに関連する権限データも適切に処理されます。
   * 
   * @param userId - 削除するユーザーのID
   * @returns 削除成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  deleteUser: (userId: UserId) => Promise<Result<undefined, AuthzUserCaseError>>;

  /**
   * 新しいユーザーを作成
   * 
   * ユーザープロファイル情報を受け取り、新しいユーザーをシステムに登録します。
   * ユーザーIDは自動的に生成され、作成されたユーザーのIDが返されます。
   * 
   * @param profile - 作成するユーザーのプロファイル情報（IDは自動生成）
   * @returns 作成されたユーザーのIDまたはエラーを含むPromise<Result>
   */
  createUser: (profile: Omit<UserProfile, "id">) => Promise<Result<UserId, AuthzUserCaseError>>;

  /**
   * 既存ユーザーの情報を更新
   * 
   * ユーザープロファイル情報を受け取り、既存ユーザーの情報を更新します。
   * ユーザーIDは変更されず、その他のフィールドが更新されます。
   * 
   * @param profile - 更新するユーザーのプロファイル情報
   * @returns 更新成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  updateUser: (profile: UserProfile) => Promise<Result<undefined, AuthzUserCaseError>>;

  /**
   * 指定されたリソースに対するユーザーのアクセス権限を確認
   * 
   * ユーザーIDと複数のリソースを指定して、それらのリソースに対する
   * ユーザーのアクセス権限（読み取り・書き込み）を判定します。
   * 明示的な権限設定がない場合はデフォルトポリシーが適用されます。
   * 
   * @param userId - 権限を確認するユーザーのID
   * @param resources - 権限を確認するリソースのマップ（キー: リソース識別子、値: Resource）
   * @returns リソース識別子をキーとしたアクセス権限マップまたはエラーを含むPromise<Result>
   */
  canAccess(
    userId: UserId,
    resources: Record<string, Resource>,
  ): Promise<Result<Record<string, ResourceAccess>, AuthzUserCaseError>>;

  /**
   * ユーザーのリソース権限を更新
   * 
   * 指定されたユーザーとリソースに対する権限設定を更新します。
   * 部分的な更新が可能で、指定されていない権限は既存の設定を保持します。
   * 
   * @param userId - 権限を更新するユーザーのID
   * @param resource - 権限を更新するリソース
   * @param access - 更新する権限設定（部分的な更新が可能）
   * @returns 更新成功時はundefined、エラー時はエラーを含むPromise<Result>
   */
  updatePermission: (
    userId: UserId,
    resource: Resource,
    access: Partial<ResourceAccess>,
  ) => Promise<Result<undefined, AuthzUserCaseError>>;
}

/**
 * 認可ユースケース実装クラス
 * 
 * AuthorizationUseCaseインターフェースの具体的な実装です。
 * ドメインモデルとリポジトリを組み合わせて、認可システムの
 * ビジネスロジックを実現します。すべての操作はトランザクション内で
 * 実行され、データの整合性を保証します。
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

  async listUsers(): Promise<Result<UserId[], AuthzUserCaseError>> {
    return this.transactionManager.executeInTx(async (tx) => {
      const users = await this.userRepo.listUsers(tx);
      if (users.success === false) {
        return Result.err({
          type: "RepositoryError",
          message: users.error.message,
        });
      }
      return Result.ok(users.value);
    });
  }

  async getUser(
    userId: UserId,
  ): Promise<
    Result<{ id: UserId; name?: string; depertment?: string } | null, AuthzUserCaseError>
  > {
    const user = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.getUserById(tx, userId);
    });

    if (user.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: user.error.message,
      });
    }

    if (!user.value) {
      return Result.ok(null);
    }

    return Result.ok({
      id: user.value.id,
      name: user.value.name,
      depertment: user.value.depertment,
    });
  }

  async createUser(
    userProfile: Omit<UserProfile, "id">,
  ): Promise<Result<UserId, AuthzUserCaseError>> {
    const user = UserModel.create(userProfile);
    if (user.success === false) {
      return Result.err({ type: "InvalidInput", message: user.error.message });
    }

    const result = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.saveUser(tx, user.value);
    });

    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(result.value.id);
  }

  async updateUser(userProfile: UserProfile): Promise<Result<undefined, AuthzUserCaseError>> {
    const user = UserModel.fromObject(userProfile);
    if (user.success === false) {
      return Result.err({ type: "InvalidInput", message: user.error.message });
    }

    const result = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.saveUser(tx, user.value);
    });
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(undefined);
  }

  async deleteUser(userId: UserId): Promise<Result<undefined, AuthzUserCaseError>> {
    const result = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.deleteUser(tx, userId);
    });
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(undefined);
  }

  async canAccess(
    userId: UserId,
    resources: Record<string, Resource>,
  ): Promise<Result<Record<string, ResourceAccess>, AuthzUserCaseError>> {
    const resourceModels: Record<string, ResourceModel> = {};
    for (const [key, res] of Object.entries(resources)) {
      const resourceModel = ResourceModel.fromObject(res);
      if (resourceModel.success === false) {
        return Result.err({
          type: "InvalidInput",
          message: `Invalid resource data for ${key}: ${resourceModel.error.message}`,
        });
      }
      resourceModels[key] = resourceModel.value;
    }

    const { user, permissions } = await this.transactionManager.executeInTx(async (tx) => {
      const permissions = await this.permissionRepo.getPermissions(tx, userId, resourceModels);
      const user = await this.userRepo.getUserById(tx, userId);
      return { user, permissions };
    });

    if (permissions.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: permissions.error.message,
      });
    }
    if (user.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: user.error.message,
      });
    }
    if (!user.value) {
      return Result.err({
        type: "InvalidInput",
        message: `User with ID ${userId} does not exist.`,
      });
    }

    const accesses: Record<string, ResourceAccess> = {};
    for (const [key, res] of Object.entries(resourceModels)) {
      const permission = permissions.value ? permissions.value[key] : null;
      accesses[key] = ResourcePermissionModel.canAccess(
        user.value,
        res,
        permission,
        this.defaultPermissionPolicy,
      );
    }
    return Result.ok(accesses);
  }

  async updatePermission(
    userId: UserId,
    resource: Resource,
    access: { canRead?: boolean; canWrite?: boolean },
  ): Promise<Result<undefined, AuthzUserCaseError>> {
    const resourceModel = ResourceModel.fromObject(resource);
    if (resourceModel.success === false) {
      return Result.err({
        type: "InvalidInput",
        message: `Invalid resource data: ${resourceModel.error.message}`,
      });
    }

    return this.transactionManager.executeInTx(async (tx) => {
      const permissions = await this.permissionRepo.getPermissions(tx, userId, {
        [resource.id]: resourceModel.value,
      });
      if (permissions.success === false) {
        return Result.err({
          type: "RepositoryError",
          message: permissions.error.message,
        });
      }

      const updatedPermission = ResourcePermissionModel.update(
        permissions.value ? permissions.value[resource.id] : null,
        access,
      );
      if (updatedPermission.success === false) {
        return Result.err({
          type: "InvalidInput",
          message: updatedPermission.error.message,
        });
      }

      const result = await this.permissionRepo.savePermission(tx, updatedPermission.value);
      if (result.success === false) {
        return Result.err({
          type: "RepositoryError",
          message: result.error.message,
        });
      }
      return Result.ok(undefined);
    });
  }
}
