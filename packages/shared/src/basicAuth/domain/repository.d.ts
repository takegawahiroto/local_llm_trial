import type { TransactionHandle } from "../../transaction";
import type { UserAuthInfo } from "./model";
export interface BasicAuthInfoRepository {
    /**
     * ユーザー名で認証情報を取得
     *
     * @param username - ユーザー名
     * @returns 認証情報またはnull
     */
    getUserAuthInfoByUsername: (tx: TransactionHandle, username: string) => Promise<UserAuthInfo | null>;
    /**
     * ユーザー認証情報を保存
     *
     * @param userAuthInfo - 保存するユーザー認証情報
     */
    saveUserAuthInfo: (tx: TransactionHandle, userAuthInfo: UserAuthInfo) => Promise<void>;
}
export declare class FixedBasicAuthInfoRepository implements BasicAuthInfoRepository {
    private readonly userAuthInfoList;
    constructor(userAuthInfoList: UserAuthInfo[]);
    getUserAuthInfoByUsername(_tx: unknown, username: string): Promise<UserAuthInfo | null>;
    saveUserAuthInfo(_tx: unknown, _userAuthInfo: UserAuthInfo): Promise<void>;
}
