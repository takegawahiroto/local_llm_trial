import {
  type DependencyToken,
  defineDependency,
  defineProvider,
  type TransactionAdapter,
  type TransactionManager,
} from "..";
import type { BasicAuthInfoRepository, PasswordPolicy, UserAuthInfo } from "./domain";
import type { DrizzlePgTransaction } from "./infra/drizzle-pg/repository";
import {
  argon2PasswordHasher,
  BasicAuthUseCase,
  minimum8CharsPasswordPolicy,
  type PasswordHasher,
} from "./usecase";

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
          const { FixedBasicAuthInfoRepository } = await import("./infra/fixed");
          return new FixedBasicAuthInfoRepository(creds);
        },
      }),
    drizzlePg: (adapterToken: DependencyToken<TransactionAdapter<DrizzlePgTransaction>>) =>
      defineProvider(deps.BasicAuthInfoRepository, {
        dependencies: {
          adapter: adapterToken,
        },
        factory: async ({ adapter }) => {
          const { DrizzlePgBasicAuthInfoRepository } = await import(
            "./infra/drizzle-pg/repository"
          );
          return new DrizzlePgBasicAuthInfoRepository(adapter);
        },
      }),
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
