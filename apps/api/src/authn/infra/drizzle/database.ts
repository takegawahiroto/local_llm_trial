import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { PgliteDatabase } from "drizzle-orm/pglite";
import { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type Database = PgliteDatabase<typeof schema> | NodePgDatabase<typeof schema>;

export function createPgliteDatabase(): Database {
  const client = new PGlite();
  const db = drizzle<typeof schema>(client);
  return db;
}

export function createNodePgDatabase(databaseUrl: string): Database {
  const db = drizzle<typeof schema>(databaseUrl);
  return db;
}
