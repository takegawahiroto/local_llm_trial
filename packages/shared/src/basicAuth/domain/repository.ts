import type { TransactionHandle } from "@shared/transaction";
import type { UserAuthInfo } from "./model";

export interface BasicAuthInfoRepository {
  /**
   * ユーザー名で認証情報を取得
   *
   * @param username - ユーザー名
   * @returns 認証情報またはnull
   */
  getUserAuthInfoByUsername: (
    tx: TransactionHandle,
    username: string,
  ) => Promise<UserAuthInfo | null>;

  /**
   * ユーザー認証情報を保存
   *
   * @param userAuthInfo - 保存するユーザー認証情報
   */
  saveUserAuthInfo: (tx: TransactionHandle, userAuthInfo: UserAuthInfo) => Promise<void>;
}

export class FixedBasicAuthInfoRepository implements BasicAuthInfoRepository {
  private readonly userAuthInfoList: UserAuthInfo[];

  constructor(userAuthInfoList: UserAuthInfo[]) {
    this.userAuthInfoList = userAuthInfoList;
  }

  async getUserAuthInfoByUsername(_tx: unknown, username: string): Promise<UserAuthInfo | null> {
    const userAuthInfo = this.userAuthInfoList.find((info) => info.username === username);
    return userAuthInfo || null; // ユーザーが見つからない場合はnullを返す
  }

  async saveUserAuthInfo(_tx: unknown, _userAuthInfo: UserAuthInfo): Promise<void> {
    throw new Error("FixedBasicAuthInfoRepository does not support saving user auth info.");
  }
}
