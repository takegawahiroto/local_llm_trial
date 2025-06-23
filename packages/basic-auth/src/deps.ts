import {
  type DependencyToken,
  defineDependency,
  defineProvider,
  type TransactionAdapter,
  type TransactionManager,
} from "@repo/shared";
import type { BasicAuthInfoRepository, PasswordPolicy, UserAuthInfo } from "./domain/index.js";
import { BasicAuthUseCase, type PasswordHasher } from "./usecase/index.js";

export const deps = {
  BasicAuthUseCase: defineDependency<BasicAuthUseCase>("BasicAuthUseCase"),
  BasicAuthInfoRepository: defineDependency<BasicAuthInfoRepository>("BasicAuthInfoRepository"),
};

export const providers = {
  BasicAuthInfoRepository: {
    fixed: (creds: UserAuthInfo[]) =>
      defineProvider(deps.BasicAuthInfoRepository, {
        dependencies: {},
        factory: async () => {
          const { FixedBasicAuthInfoRepository } = await import("./infra/db-fixed.js");
          return new FixedBasicAuthInfoRepository(creds);
        },
      }),
    drizzlePg: (
      adapterToken: DependencyToken<
        TransactionAdapter<import("@repo/shared/transaction/drizzle-pg").DrizzlePgTransaction>
      >,
    ) =>
      defineProvider(deps.BasicAuthInfoRepository, {
        dependencies: {
          adapter: adapterToken,
        },
        factory: async ({ adapter }) => {
          const { DrizzlePgBasicAuthInfoRepository } = await import("./infra/db-drizzle-pg.js");
          return new DrizzlePgBasicAuthInfoRepository(adapter);
        },
      }),
    dynamoDB: (
      adapterToken: DependencyToken<
        TransactionAdapter<import("@repo/shared/transaction/dynamodb").DynamoDBTransaction>
      >,
      tableName?: string,
    ) => {
      return defineProvider(deps.BasicAuthInfoRepository, {
        dependencies: {
          adapter: adapterToken,
        },
        factory: async ({ adapter }) => {
          const { DynamoDBBasicAuthInfoRepository } = await import("./infra/db-dynamodb.js");
          return new DynamoDBBasicAuthInfoRepository(adapter, tableName);
        },
      });
    },
  },
  BasicAuthUseCase: (
    managerToken: DependencyToken<TransactionManager>,
    config?: ConstructorParameters<typeof BasicAuthUseCase>[0]["config"],
    passwordPolicy?: PasswordPolicy,
    passwordHasher?: PasswordHasher,
  ) =>
    defineProvider(deps.BasicAuthUseCase, {
      dependencies: {
        transactionManager: managerToken,
        authInfoRepo: deps.BasicAuthInfoRepository,
      },
      factory: async ({ authInfoRepo, transactionManager }) => {
        const { argon2PasswordHasher } = await import("./infra/password-hasher-argon2.js");
        const { minimum8CharsPasswordPolicy } = await import(
          "./infra/password-policy-min8chars.js"
        );

        return new BasicAuthUseCase({
          basicAuthInfoRepo: authInfoRepo,
          passwordPolicy: passwordPolicy ?? minimum8CharsPasswordPolicy,
          passwordHasher: passwordHasher ?? argon2PasswordHasher,
          transactionManager,
          config,
        });
      },
    }),
};
