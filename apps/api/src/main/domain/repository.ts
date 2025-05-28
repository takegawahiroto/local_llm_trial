import { Result } from "../../commons";
import { createToken } from "../../di";
import { UserId, UserModel, ResourcePermissionModel, ResourceModel } from "./model";

/**
 * ユーザーリポジトリのDIトークン
 * 
 * 依存性注入コンテナでUserRepositoryインターフェースの実装を
 * 識別するためのトークン。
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
 * 
 * ユーザーデータの永続化層への操作を抽象化するインターフェース。
 * CRUD操作（作成、読み取り、更新、削除）を提供し、データベースや
 * 外部ストレージの具体的な実装から独立しています。
 * 
 * すべてのメソッドはResult型を返し、エラーハンドリングを型安全に行います。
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
   * @example
   * ```typescript
   * const userIds = await userRepository.listUsers();
   * if (userIds.success) {
   *   console.log(`${userIds.value.length}人のユーザーが見つかりました`);
   * } else {
   *   console.error('ユーザー一覧の取得に失敗:', userIds.error.message);
   * }
   * ```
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
   * @example
   * ```typescript
   * const user = await userRepository.getUserById(userId);
   * if (user.success) {
   *   if (user.value) {
   *     console.log('ユーザーが見つかりました:', user.value.name);
   *   } else {
   *     console.log('指定されたIDのユーザーは存在しません');
   *   }
   * } else {
   *   console.error('ユーザー取得エラー:', user.error.message);
   * }
   * ```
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
   * @example
   * ```typescript
   * const savedUser = await userRepository.saveUser(userModel);
   * if (savedUser.success) {
   *   console.log('ユーザーが正常に保存されました:', savedUser.value.id);
   * } else {
   *   console.error('ユーザー保存エラー:', savedUser.error.message);
   * }
   * ```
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
   * @example
   * ```typescript
   * const result = await userRepository.deleteUser(userId);
   * if (result.success) {
   *   console.log('ユーザーが正常に削除されました');
   * } else {
   *   console.error('ユーザー削除エラー:', result.error.message);
   * }
   * ```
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
 * ユーザーのリソースに対する権限データの永続化層への操作を抽象化する
 * インターフェース。権限の取得と保存機能を提供し、データベースや
 * 外部ストレージの具体的な実装から独立しています。
 * 
 * すべてのメソッドはResult型を返し、エラーハンドリングを型安全に行います。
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
   * @example
   * ```typescript
   * const resources = {
   *   'doc1': documentResource,
   *   'file1': fileResource
   * };
   * const permissions = await permissionRepository.getPermissions(userId, resources);
   * if (permissions.success) {
   *   if (permissions.value) {
   *     console.log('doc1への読み取り権限:', permissions.value['doc1']?.canRead);
   *   } else {
   *     console.log('権限設定が見つかりません');
   *   }
   * } else {
   *   console.error('権限取得エラー:', permissions.error.message);
   * }
   * ```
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
   * @example
   * ```typescript
   * const savedPermission = await permissionRepository.savePermission(permissionModel);
   * if (savedPermission.success) {
   *   console.log('権限が正常に保存されました');
   * } else {
   *   console.error('権限保存エラー:', savedPermission.error.message);
   * }
   * ```
   */
  savePermission: (permission: ResourcePermissionModel) => Promise<Result<ResourcePermissionModel, PermissionRepositoryError>>;
}
