import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import {
  AsyncLocalStorageTransactionManager,
  type TransactionAdapter,
  type TransactionalDatabase,
  type TransactionManager,
} from "../transaction.js";

/** Drizzle ORM (PostgreSQL/PGlite)のトランザクション型 */
export type DrizzlePgTransaction =
  | Parameters<Parameters<NodePgDatabase["transaction"]>[0]>[0]
  | Parameters<Parameters<PgliteDatabase["transaction"]>[0]>[0];

/** Drizzle ORM (PostgreSQL/PGlite)のデータベースインターフェース */
export interface DrizzlePgDatabase extends TransactionalDatabase<DrizzlePgTransaction> {
  transaction: <T>(fn: (tx: DrizzlePgTransaction) => Promise<T>) => Promise<T>;
}

/** 
Drizzle ORM (PostgreSQL/PGlite)用のトランザクションマネージャーとアダプターを作成します。

@param db - Drizzleデータベースインスタンス
@returns トランザクションマネージャーとアダプターのオブジェクト
 */
export const createDrizzlePgTransaction = (db: DrizzlePgDatabase) => {
  const transanctionManager = new AsyncLocalStorageTransactionManager<DrizzlePgTransaction>(db);

  return {
    transactionManager: transanctionManager as TransactionManager,
    transactionAdapter: transanctionManager as TransactionAdapter<DrizzlePgTransaction>,
  };
};
