import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import {
  AsyncLocalStorageTransactionManager,
  type TransactionAdapter,
  type TransactionalDatabase,
  type TransactionManager,
} from "../transaction.js";

export type DrizzlePgTransaction =
  | Parameters<Parameters<NodePgDatabase["transaction"]>[0]>[0]
  | Parameters<Parameters<PgliteDatabase["transaction"]>[0]>[0];

export interface DrizzlePgDatabase extends TransactionalDatabase<DrizzlePgTransaction> {
  transaction: <T>(fn: (tx: DrizzlePgTransaction) => Promise<T>) => Promise<T>;
}

export const createDrizzlePgTransaction = (db: DrizzlePgDatabase) => {
  const transanctionManager = new AsyncLocalStorageTransactionManager<DrizzlePgTransaction>(db);

  return {
    transactionManager: transanctionManager as TransactionManager,
    transactionAdapter: transanctionManager as TransactionAdapter<DrizzlePgTransaction>,
  };
};
