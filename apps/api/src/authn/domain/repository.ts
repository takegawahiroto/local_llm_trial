import { Result } from "../../commons";
import { createToken } from "../../di";
import { UserId, UserModel, ResourcePermissionModel, ResourceModel } from "./model";

/**
 * ユーザーリポジトリのDIトークン
 */
export const USER_REPOSITORY = createToken<UserRepository>('UserRepository');

/**
 * ユーザーリポジトリエラー型
 * 
 * ユーザーリポジトリ操作で発生する可能性のあるエラーの種類を定義します。
 * 現在は内部エラーのみをサポートしていますが、将来的に他のエラー型を
 * 追加することができます。
 */
export type UserRepositoryError =
  | { type: 'InternalError'; message: string };

/**
 * ユーザーリポジトリインターフェース
 */
export interface UserRepository {
  /**
   * 全ユーザーのIDリストを取得
   * 
   * システムに登録されているすべてのユーザーのIDを取得します。
   * 大量のユーザーが存在する場合は、ページネーションの実装を
   * 検討する必要があります。
   * 
   * @returns ユーザーIDの配列またはエラーを含むPromise<Result>
   * 
   */
  listUsers: () => Promise<Result<UserId[], UserRepositoryError>>;

  /**
   * 指定されたIDのユーザーを取得
   * 
   * ユーザーIDを指定して、対応するユーザーモデルを取得します。
   * 指定されたIDのユーザーが存在しない場合はnullを返します。
   * 
   * @param userId - 取得するユーザーのID
   * @returns UserModelまたはnull、またはエラーを含むPromise<Result>
   * 
   */
  getUserById: (userId: UserId) => Promise<Result<UserModel | null, UserRepositoryError>>;

  /**
   * ユーザーを保存（作成または更新）
   * 
   * 新しいユーザーの作成または既存ユーザーの更新を行います。
   * ユーザーモデルのIDが既存の場合は更新、新規の場合は作成されます。
   * 
   * @param user - 保存するユーザーモデル
   * @returns 保存されたUserModelまたはエラーを含むPromise<Result>
   * 
   */
  saveUser: (user: UserModel) => Promise<Result<UserModel, UserRepositoryError>>;

  /**
   * 指定されたIDのユーザーを削除
   * 
   * ユーザーIDを指定して、対応するユーザーをシステムから削除します。
   * 削除されたユーザーに関連する権限やデータも適切に処理される必要があります。
   * 
   * @param userId - 削除するユーザーのID
   * @returns 削除成功時はvoid、エラー時はエラーを含むPromise<Result>
   * 
   */
  deleteUser: (userId: UserId) => Promise<Result<void, UserRepositoryError>>;
}

/**
 * 権限リポジトリエラー型
 * 
 * 権限リポジトリ操作で発生する可能性のあるエラーの種類を定義します。
 * 現在は内部エラーのみをサポートしていますが、将来的に権限固有の
 * エラー型を追加することができます。
 */
export type PermissionRepositoryError =
  | { type: 'InternalError'; message: string };

/**
 * 権限リポジトリインターフェース
 * 
 */
export interface PermissionRepository {
  /**
   * 指定されたユーザーとリソースに対する権限を取得
   * 
   * ユーザーIDと複数のリソースを指定して、それらのリソースに対する
   * ユーザーの権限設定を取得します。権限が設定されていない場合はnullを返します。
   * 
   * @param userId - 権限を取得するユーザーのID
   * @param resource - 権限を確認するリソースのマップ（キー: リソース識別子、値: ResourceModel）
   * @returns リソース識別子をキーとした権限マップまたはnull、またはエラーを含むPromise<Result>
   * 
   */
  getPermissions: (userId: UserId, resource: Record<string, ResourceModel>) => Promise<Result<Record<string, ResourcePermissionModel> | null, PermissionRepositoryError>>;

  /**
   * 権限を保存（作成または更新）
   * 
   * 新しい権限の作成または既存権限の更新を行います。
   * 同じユーザーとリソースの組み合わせが既存の場合は更新、
   * 新規の場合は作成されます。
   * 
   * @param permission - 保存する権限モデル
   * @returns 保存されたResourcePermissionModelまたはエラーを含むPromise<Result>
   * 
   */
  savePermission: (permission: ResourcePermissionModel) => Promise<Result<ResourcePermissionModel, PermissionRepositoryError>>;
}
