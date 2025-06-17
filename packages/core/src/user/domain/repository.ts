import type { Tx } from "@core/shared";
import type { UserId, UserModel } from "./model";
import type { UserAuthInfo } from "../usecase";

/**
 * ユーザーリポジトリインターフェース
 */
export interface UserRepository {
  /**
   * 全ユーザーのIDリストを取得
   *
   * @returns ユーザーIDの配列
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

  /**
   * ユーザー名で認証情報を取得
   *
   * @param username - ユーザー名
   * @returns 認証情報またはnull
   */
  getUserAuthInfoByUsername: (tx: Tx, username: string) => Promise<UserAuthInfo | null>;
}
