import {
  bindPartial,
  type DependencyToken,
  type DIContainer,
  type TransactionAdapter,
  type TransactionManager,
} from "@repo/shared";
import type { LRUCache } from "lru-cache";
import type { BasicAuthInfoRepository, PasswordPolicy, UserAuthInfo } from "./domain/index.js";
import { authenticateUser, registerUserAuthInfo, type PasswordHasher } from "./usecase/index.js";

export const registerBasicAuthDependencies = (
  container: DIContainer,
  config: {
    transactionManager: DependencyToken<TransactionManager>;
    passwordHasher: DependencyToken<PasswordHasher>;
    passwordPolicy: DependencyToken<PasswordPolicy>;
    passwordCache: DependencyToken<LRUCache<string, UserAuthInfo> | undefined>;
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

  const usecases = container.register({
    key: "BasicAuthUsecases",
    dependencies: {
      basicAuthInfoRepository,
      passwordHasher: config.passwordHasher,
      passwordPolicy: config.passwordPolicy,
      passwordCache: config.passwordCache,
      transactionManager: config.transactionManager,
    },
    factory: async (deps) => {
      return {
        authenticateUser: bindPartial(authenticateUser, deps),
        registerUserAuthInfo: bindPartial(registerUserAuthInfo, deps),
      };
    },
  });

  return {
    basicAuthInfoRepository,
    basicAuthUsecases: usecases,
    passwordHasher: config.passwordHasher,
    passwordPolicy: config.passwordPolicy,
    passwordCache: config.passwordCache,
  };
};
