import type { TransactionAdapter, TransactionManager } from "@repo/shared";
import type { BasicAuthInfoRepository, PasswordPolicy, UserAuthInfo } from "./domain/index.js";
import { BasicAuthUseCase, type PasswordHasher } from "./usecase/index.js";

// Repository Factory Functions
export async function createBasicAuthInfoRepositories() {
  return {
    fixed: async (creds: UserAuthInfo[]): Promise<BasicAuthInfoRepository> => {
      const { FixedBasicAuthInfoRepository } = await import("./infra/db-fixed.js");
      return new FixedBasicAuthInfoRepository(creds);
    },
    drizzlePg: async (
      adapter: TransactionAdapter<import("@repo/shared/infra/drizzle-pg").DrizzlePgTransaction>,
    ): Promise<BasicAuthInfoRepository> => {
      const { DrizzlePgBasicAuthInfoRepository } = await import("./infra/db-drizzle-pg.js");
      return new DrizzlePgBasicAuthInfoRepository(adapter);
    },
    dynamoDB: async (
      adapter: TransactionAdapter<import("@repo/shared/infra/dynamodb").DynamoDBTransaction>,
      tableName?: string,
    ): Promise<BasicAuthInfoRepository> => {
      const { DynamoDBBasicAuthInfoRepository } = await import("./infra/db-dynamodb.js");
      return new DynamoDBBasicAuthInfoRepository(adapter, tableName);
    },
  };
}

// UseCase Factory Function
export async function createBasicAuthUseCase(deps: {
  transactionManager: TransactionManager;
  basicAuthInfoRepository: BasicAuthInfoRepository;
  config?: ConstructorParameters<typeof BasicAuthUseCase>[0]["config"];
  passwordPolicy?: PasswordPolicy;
  passwordHasher?: PasswordHasher;
}): Promise<BasicAuthUseCase> {
  const { argon2PasswordHasher } = await import("./infra/password-hasher-argon2.js");
  const { minimum8CharsPasswordPolicy } = await import("./infra/password-policy-min8chars.js");

  return new BasicAuthUseCase({
    basicAuthInfoRepo: deps.basicAuthInfoRepository,
    passwordPolicy: deps.passwordPolicy ?? minimum8CharsPasswordPolicy,
    passwordHasher: deps.passwordHasher ?? argon2PasswordHasher,
    transactionManager: deps.transactionManager,
    config: deps.config,
  });
}

// All-in-one factory function
export async function createBasicAuthDependencies(config: {
  transactionManager: TransactionManager;
  repository:
    | {
        type: "fixed";
        creds: UserAuthInfo[];
      }
    | {
        type: "drizzlePg";
        adapter: TransactionAdapter<import("@repo/shared/infra/drizzle-pg").DrizzlePgTransaction>;
      }
    | {
        type: "dynamoDB";
        adapter: TransactionAdapter<import("@repo/shared/infra/dynamodb").DynamoDBTransaction>;
        tableName?: string;
      };
  basicAuthConfig?: ConstructorParameters<typeof BasicAuthUseCase>[0]["config"];
  passwordPolicy?: PasswordPolicy;
  passwordHasher?: PasswordHasher;
}) {
  const repositories = await createBasicAuthInfoRepositories();

  let basicAuthInfoRepository: BasicAuthInfoRepository;

  switch (config.repository.type) {
    case "fixed":
      basicAuthInfoRepository = await repositories.fixed(config.repository.creds);
      break;
    case "drizzlePg":
      basicAuthInfoRepository = await repositories.drizzlePg(config.repository.adapter);
      break;
    case "dynamoDB":
      basicAuthInfoRepository = await repositories.dynamoDB(
        config.repository.adapter,
        config.repository.tableName,
      );
      break;
  }

  const basicAuthUseCase = await createBasicAuthUseCase({
    transactionManager: config.transactionManager,
    basicAuthInfoRepository,
    config: config.basicAuthConfig,
    passwordPolicy: config.passwordPolicy,
    passwordHasher: config.passwordHasher,
  });

  return {
    basicAuthInfoRepository,
    basicAuthUseCase,
  };
}
