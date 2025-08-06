import {
  BasicAuthService,
  FixedBasicAuthInfoRepository,
} from "@pkshatechnology/ags-swe-basic-auth";
import { argon2PasswordHasher } from "@pkshatechnology/ags-swe-basic-auth/infra/password-hasher-argon2";
import { NoopTransactionManager } from "@pkshatechnology/ags-swe-shared";
import { z } from "zod";
import { createAlgoApiClient } from "./infra/algo-api/api.js";
import { createDrizzlePgDeps, drizzlePgConfigSchema } from "./infra/db-drizzle-pg/config.js";
import { JdenticonGenerator } from "./infra/icon-generator/jdenticon-generator.js";
import type { IconGeneratorPort } from "./ports/index.js";

/** コアパッケージの設定スキーマ */
export const coreConfigSchema = z.object({
  s3EndpointUrl: z.string().optional(),
  db: drizzlePgConfigSchema,
  algoApiEndpoint: z.string(),
});

/** コアパッケージの秘密情報スキーマ */
export const coreSecretsSchema = z.object({});

/**
 * コアパッケージの依存関係を作成します。
 *
 * @param configInput - 設定の入力値
 * @param secretsInput - 秘密情報の入力値
 * @returns 依存関係オブジェクト
 */
export const createCoreDeps = async (
  configInput: z.input<typeof coreConfigSchema>,
  secretsInput: z.input<typeof coreSecretsSchema>,
) => {
  const config = coreConfigSchema.parse(configInput);
  const secrets = coreSecretsSchema.parse(secretsInput);

  const iconGenerator = new JdenticonGenerator();

  const hashedPassword = await argon2PasswordHasher.hashPassword("admin");
  const basicAuthInfoRepository = new FixedBasicAuthInfoRepository([
    {
      username: "admin",
      userId: "admin-user-id",
      ...hashedPassword,
    },
  ]);

  const dbDeps = await createDrizzlePgDeps(config.db);

  const authService = new BasicAuthService({
    repository: basicAuthInfoRepository,
    transactionManager: new NoopTransactionManager(),
    hasher: argon2PasswordHasher,
  });

  const algoApiClient = createAlgoApiClient(config.algoApiEndpoint);

  return {
    iconGenerator: iconGenerator as IconGeneratorPort,
    authService,
    algoApiClient,

    coreConfig: config,
    coreSecrets: secrets,

    ...dbDeps,
  };
};

/** コア設定の型 */
export type CoreConfig = z.output<typeof coreConfigSchema>;
/** コア秘密情報の型 */
export type CoreSecrets = z.output<typeof coreSecretsSchema>;
/** コア依存関係の型 */
export type CoreDeps = Awaited<ReturnType<typeof createCoreDeps>>;

/**
 * ローカル開発環境用の依存関係を上書きする
 * @param coreDeps 依存関係
 * */
export const overrideCoreLocalDeps = (_coreDeps: CoreDeps) => {};
