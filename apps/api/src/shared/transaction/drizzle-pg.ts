import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { type DIContainer, defineDependency, defineProvider } from "../di";
import { TransactionManagerAsyncLocalStorage } from "./types";

export type DrizzlePgDatabase = PgliteDatabase | NodePgDatabase;
export type DrizzlePgTransaction = Parameters<Parameters<DrizzlePgDatabase["transaction"]>[0]>[0];

export const drizzlePgDatabase = defineDependency<DrizzlePgDatabase>("Shared.DrizzleDatabase");

export const drizzlePgTransactionManager = defineProvider(
  defineDependency<TransactionManagerAsyncLocalStorage<DrizzlePgTransaction>>(
    "Shared.DrizzleTransactionManager",
  ),
  {
    dependencies: {
      drizzlePgDatabase,
    },
    factory: ({ drizzlePgDatabase }) => {
      return new TransactionManagerAsyncLocalStorage<DrizzlePgTransaction>(drizzlePgDatabase);
    },
  },
);

export const registerDrizzlePgTransactionManager = (
  container: DIContainer,
  database: DrizzlePgDatabase,
) => {
  container.registerValue(drizzlePgDatabase, database);
  container.registerProvider(drizzlePgTransactionManager);
};
