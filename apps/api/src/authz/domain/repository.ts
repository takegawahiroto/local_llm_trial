import type { Tx } from "../../shared";
import type { UserId, UserModel, ResourcePermissionModel, ResourceModel } from "./model";

/**
 * ユーザーリポジトリインターフェース
 */
export interface UserRepository {
  /**
   * 全ユーザーのIDリストを取得
   *
   * システムに登録されているすべてのユーザーのIDを取得します。
   *
   * @returns ユーザーIDの配列
   *
   */
  listUsers: (tx: Tx) => Promise<UserId[]>;

  /**
   * 指定されたIDのユーザーを取得
   *
   * ユーザーIDを指定して、対応するユーザーモデルを取得します。
   * 指定されたIDのユーザーが存在しない場合はnullを返します。
   *
   * @param userId - 取得するユーザーのID
   * @returns UserModelまたはnull
   *
   */
  getUserById: (tx: Tx, userId: UserId) => Promise<UserModel | null>;

  /**
   * ユーザーを保存（作成または更新）
   *
   * 新しいユーザーの作成または既存ユーザーの更新を行います。
   * ユーザーモデルのIDが既存の場合は更新、新規の場合は作成されます。
   *
   * @param userId - 保存するユーザーモデル
   * @returns 保存されたUserModel
   *
   */
  saveUser: (tx: Tx, user: UserModel) => Promise<void>;

  /**
   * 指定されたIDのユーザーを削除
   *
   * ユーザーIDを指定して、対応するユーザーをシステムから削除します。
   * 削除されたユーザーに関連する権限やデータも適切に処理される必要があります。
   *
   * @param userId - 削除するユーザーのID
   * @returns 削除成功時はvoid
   *
   */
  deleteUser: (tx: Tx, userId: UserId) => Promise<void>;
}

/**
 * 権限リポジトリインターフェース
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
   * @returns リソース識別子をキーとした権限マップ
   *
   */
  getPermissions: (
    tx: Tx,
    userId: UserId,
    resource: Record<string, ResourceModel>,
  ) => Promise<Record<string, ResourcePermissionModel | null>>;

  /**
   * 権限を保存（作成または更新）
   *
   * 新しい権限の作成または既存権限の更新を行います。
   * 同じユーザーとリソースの組み合わせが既存の場合は更新、
   * 新規の場合は作成されます。
   *
   * @param permission - 保存する権限モデル
   * @returns 保存されたResourcePermissionModel
   *
   */
  savePermission: (tx: Tx, permission: ResourcePermissionModel) => Promise<void>;
}
