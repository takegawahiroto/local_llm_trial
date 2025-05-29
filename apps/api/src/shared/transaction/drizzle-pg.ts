import { defineDependency, defineImpl } from "../di";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { TransactionAdapter, TransactionManagerAsyncLocalStorage } from "./types";

export type DrizzlePgDatabase = PgliteDatabase | NodePgDatabase;
export type DrizzlePgTransaction = Parameters<Parameters<DrizzlePgDatabase["transaction"]>[0]>[0];

export const drizzlePgDatabase = defineDependency<DrizzlePgDatabase>("Shared.DrizzleDatabase");

export const drizzlePgTransactionManager = defineImpl(
  defineDependency<TransactionManagerAsyncLocalStorage<DrizzlePgTransaction>>(
    "Shared.DrizzleTransactionManager",
  ),
  {
    dependencies: {
      drizzlePgDatabase,
    },
    factory: ({ drizzlePgDatabase }) => {
      const txContainer = new TransactionAdapter<DrizzlePgTransaction>();
      return new TransactionManagerAsyncLocalStorage<DrizzlePgTransaction>(
        drizzlePgDatabase,
        txContainer,
      );
    },
  },
);
