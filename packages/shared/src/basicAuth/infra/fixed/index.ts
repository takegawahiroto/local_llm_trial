import type { TransactionHandle } from "../../../transaction";

import type { UserAuthInfo } from "../../domain/model";
import type { BasicAuthInfoRepository } from "../../domain/repository";

/**
 * 固定のユーザー認証情報を使用するBasicAuthInfoRepositoryの実装
 * ユーザー認証情報はコンストラクタで渡されたリストから取得されます。
 * 保存機能はサポートされていません。
 */
export class FixedBasicAuthInfoRepository implements BasicAuthInfoRepository {
  private readonly userAuthInfoList: UserAuthInfo[];

  constructor(userAuthInfoList: UserAuthInfo[]) {
    this.userAuthInfoList = userAuthInfoList;
  }

  async getUserAuthInfoByUsername(
    _tx: TransactionHandle,
    username: string,
  ): Promise<UserAuthInfo | null> {
    const userAuthInfo = this.userAuthInfoList.find((info) => info.username === username);
    return userAuthInfo || null; // ユーザーが見つからない場合はnullを返す
  }

  async saveUserAuthInfo(_tx: TransactionHandle, _userAuthInfo: UserAuthInfo): Promise<void> {
    throw new Error("FixedBasicAuthInfoRepository does not support saving user auth info.");
  }
}
