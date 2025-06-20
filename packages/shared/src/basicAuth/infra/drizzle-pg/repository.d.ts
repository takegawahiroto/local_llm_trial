import type { TransactionAdapter, TransactionHandle } from "../../../transaction";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { BasicAuthInfoRepository, UserAuthInfo } from "../../domain";
export type DrizzlePgDatabase = PgliteDatabase | NodePgDatabase;
export type DrizzlePgTransaction = Parameters<Parameters<DrizzlePgDatabase["transaction"]>[0]>[0];
/**
 * Drizzle implementation of UserRepository
 */
export declare class DrizzlePgBasicAuthInfoRepository implements BasicAuthInfoRepository {
    private readonly transactionAdapter;
    constructor(transaction: TransactionAdapter<DrizzlePgTransaction>);
    getUserAuthInfoByUsername(tx: TransactionHandle, username: string): Promise<UserAuthInfo | null>;
    saveUserAuthInfo(tx: TransactionHandle, userAuthInfo: UserAuthInfo): Promise<void>;
}
