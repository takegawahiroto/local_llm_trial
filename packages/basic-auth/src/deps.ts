import type {
  DependencyToken,
  DIContainer,
  TransactionAdapter,
  TransactionManager,
} from "@repo/shared";
import type { BasicAuthInfoRepository, PasswordPolicy, UserAuthInfo } from "./domain/index.js";
import { BasicAuthUseCase, type PasswordHasher } from "./usecase/index.js";

export const registerBasicAuthDependencies = (
  container: DIContainer,
  config: {
    passwordPolicy: DependencyToken<PasswordPolicy>;
    passwordHasher: DependencyToken<PasswordHasher>;
    transactionManager: DependencyToken<TransactionManager>;
    repository:
      | {
          type: "mock";
          creds: UserAuthInfo[];
        }
      | {
          type: "drizzlePg";
          adapter: DependencyToken<
            TransactionAdapter<import("@repo/shared/infra/drizzle-pg").DrizzlePgTransaction>
          >;
        }
      | {
          type: "dynamoDB";
          adapter: DependencyToken<
            TransactionAdapter<import("@repo/shared/infra/dynamodb").DynamoDBTransaction>
          >;
          tableName: string;
        };
  },
) => {
  const basicAuthInfoRepository = ((): DependencyToken<BasicAuthInfoRepository> => {
    switch (config.repository.type) {
      case "mock": {
        const creds = config.repository.creds;
        return container.register({
          key: "BasicAuthInfoRepository",
          factory: async () => {
            const { FixedBasicAuthInfoRepository } = await import("./infra/db-mock.js");
            return new FixedBasicAuthInfoRepository(creds);
          },
        });
      }
      case "drizzlePg": {
        const adapter = config.repository.adapter;
        return container.register({
          key: "BasicAuthInfoRepository",
          dependencies: {
            adapter,
          },
          factory: async ({ adapter }) => {
            const { DrizzlePgBasicAuthInfoRepository } = await import("./infra/db-drizzle-pg.js");
            return new DrizzlePgBasicAuthInfoRepository(adapter);
          },
        });
      }
      case "dynamoDB": {
        const dynamoAdapter = config.repository.adapter;
        const tableName = config.repository.tableName;
        return container.register({
          key: "BasicAuthInfoRepository",
          dependencies: {
            dynamoAdapter,
          },
          factory: async ({ dynamoAdapter }) => {
            const { DynamoDBBasicAuthInfoRepository } = await import("./infra/db-dynamodb.js");
            return new DynamoDBBasicAuthInfoRepository(dynamoAdapter, tableName);
          },
        });
      }
      default:
        throw new Error("Unsupported repository type");
    }
  })();

  const basicAuthUseCase = container.register({
    key: "BasicAuthUseCase",
    dependencies: {
      basicAuthInfoRepository,
      passwordPolicy: config.passwordPolicy,
      passwordHasher: config.passwordHasher,
      transactionManager: config.transactionManager,
    },
    factory: async ({
      basicAuthInfoRepository,
      passwordPolicy,
      passwordHasher,
      transactionManager,
    }) => {
      return new BasicAuthUseCase({
        basicAuthInfoRepo: basicAuthInfoRepository,
        passwordPolicy,
        passwordHasher,
        transactionManager,
      });
    },
  });

  return {
    basicAuthInfoRepository,
    basicAuthUseCase,
  };
};
