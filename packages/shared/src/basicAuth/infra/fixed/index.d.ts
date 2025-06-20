import type { TransactionHandle } from "../../../transaction";
import type { UserAuthInfo } from "../../domain/model";
import type { BasicAuthInfoRepository } from "../../domain/repository";
/**
 * 固定のユーザー認証情報を使用するBasicAuthInfoRepositoryの実装
 * ユーザー認証情報はコンストラクタで渡されたリストから取得されます。
 * 保存機能はサポートされていません。
 */
export declare class FixedBasicAuthInfoRepository implements BasicAuthInfoRepository {
    private readonly userAuthInfoList;
    constructor(userAuthInfoList: UserAuthInfo[]);
    getUserAuthInfoByUsername(_tx: TransactionHandle, username: string): Promise<UserAuthInfo | null>;
    saveUserAuthInfo(_tx: TransactionHandle, _userAuthInfo: UserAuthInfo): Promise<void>;
}
