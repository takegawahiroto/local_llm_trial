import { createDrizzlePgTransaction } from "@pkshatechnology/ags-swe-shared/transaction/drizzle-pg";
import { z } from "zod";
import { DrizzleUserRepository } from "./user.js";

/** Drizzle PostgreSQL接続設定のZodスキーマ */
export const drizzlePgConfigSchema = z.union([
  z.object({
    type: z.literal("node-pg-dsql"),
    clusterEndpoint: z.string(),
    databaseName: z.string().optional().default("postgres"),
  }),
  z.object({
    type: z.literal("node-pg"),
    databaseUrl: z.string().optional(),
  }),
  z.object({
    type: z.literal("pglite"),
    dataDir: z.string().optional(),
  }),
]);

/**
 * Drizzle PostgreSQLの依存関係を作成します。
 *
 * @param input - データベース接続設定
 * @returns データベース依存関係オブジェクト
 */
export const createDrizzlePgDeps = async (input: z.input<typeof drizzlePgConfigSchema>) => {
  const config = drizzlePgConfigSchema.parse(input);
  const tx = await createTx(config);

  const userRepository = new DrizzleUserRepository(tx.transactionAdapter);

  return {
    userRepository,
    ...tx,
  };
};

const createTx = async (config: z.infer<typeof drizzlePgConfigSchema>) => {
  if (config.type === "pglite") {
    console.warn(
      "Warning: Using localhost for database host. This is not recommended for production.",
    );
    const { createTestTransaction } = await import("./test-utils.js");
    return createTestTransaction(config.dataDir);
  }

  if (config.type === "node-pg-dsql") {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { DsqlSigner } = await import("@aws-sdk/dsql-signer");
    const { Pool } = await import("pg");

    const signer = new DsqlSigner({ hostname: config.clusterEndpoint });
    const token = await signer.getDbConnectAdminAuthToken();
    const pool = new Pool({
      host: config.clusterEndpoint,
      user: "admin",
      password: token,
      database: config.databaseName,
    });
    const db = drizzle(pool);
    return {
      db,
      ...createDrizzlePgTransaction(db),
    };
  }

  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: config.databaseUrl || process.env.DATABASE_URL,
  });
  const db = drizzle(pool);
  return {
    db,
    ...createDrizzlePgTransaction(db),
  };
};
