import { type DIContainer, defineDependency, defineProvider, createLogger } from "@core/shared";
import { drizzlePgTransactionManager } from "@core/shared/transaction/drizzle-pg";

import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";
import { UserAuthServiceImpl } from "./infra/auth-service";

import { type UserUseCase, UserUseCaseImpl } from "./usecase";

const logger = createLogger("UserContext");

/**
 * ユーザー管理ユースケースの依存関係トークン
 */
const useCaseToken = defineDependency<UserUseCase>("User.UseCase");

/**
 * ユーザー管理ユースケースの実装定義
 */
export const userUseCaseProvider = {
  /** ユースケースの依存関係トークン */
  token: useCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるUserUseCase
   */
  drizzlePg: defineProvider(useCaseToken, {
    dependencies: {
      /** DrizzleORM PostgreSQL用トランザクションマネージャー */
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
    },
    factory: ({ drizzlePgTransactionManager }) => {
      const userRepo = new DrizzleUserRepository(drizzlePgTransactionManager);
      const authService = new UserAuthServiceImpl();

      return new UserUseCaseImpl(userRepo, authService);
    },
  }),
};

export const registerUserContext = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
  },
) => {
  logger.info("Registering UserContext", { context: args });
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(userUseCaseProvider.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported UserManagementModule implementation: ${args.db}`);
  }
};
