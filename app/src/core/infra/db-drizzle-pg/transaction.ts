import { type DIContainer, defineDependency, defineProvider } from "@shared/di";
import { AsyncLocalStorageTransactionManager, transactionManagerToken } from "@shared/transaction";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";

export type DrizzlePgDatabase = PgliteDatabase | NodePgDatabase;
export type DrizzlePgTransaction = Parameters<Parameters<DrizzlePgDatabase["transaction"]>[0]>[0];

export const drizzlePgDatabase = defineDependency<DrizzlePgDatabase>("DrizzlePgDatabase");

export const drizzlePgTransactionManagerProvider = defineProvider(
  defineDependency<AsyncLocalStorageTransactionManager<DrizzlePgTransaction>>(
    "Shared.DrizzleTransactionManager",
  ),
  {
    dependencies: {
      drizzlePgDatabase,
    },
    factory: ({ drizzlePgDatabase }) => {
      return new AsyncLocalStorageTransactionManager<DrizzlePgTransaction>(drizzlePgDatabase);
    },
  },
);

export const registerDrizzlePgTransactionManager = (
  container: DIContainer,
  database: DrizzlePgDatabase,
) => {
  container.registerValue(drizzlePgDatabase, database);
  container.registerProvider(drizzlePgTransactionManagerProvider);
  container.registerProvider(
    defineProvider(transactionManagerToken, {
      dependencies: {
        txManager: drizzlePgTransactionManagerProvider.token,
      },
      factory: ({ txManager }) => txManager,
    }),
  );
};
