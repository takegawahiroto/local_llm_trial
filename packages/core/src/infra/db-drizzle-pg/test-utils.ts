import { createRequire } from "node:module";

import { createDrizzlePgTransaction } from "@ags-swe/shared/transaction/drizzle-pg";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schemas from "./schema.js";

const { pushSchema } = createRequire(import.meta.url)(
  "drizzle-kit/api",
) as typeof import("drizzle-kit/api");

/**
 * PGliteインスタンス作成して、スキーマを初期化
 */
export const createTestTransaction = async (dataDir?: string) => {
  const pglite = new PGlite(dataDir);

  const db = drizzle(pglite);
  const { apply } = await pushSchema(schemas, db);
  await apply();

  return {
    db,
    ...createDrizzlePgTransaction(db),
  };
};
