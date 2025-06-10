import { type DIContainer, defineDependency, defineProvider } from "@api/shared";
import { drizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";

import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";

import { type UserUseCase, UserUseCaseImpl } from "./usecase";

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
      return new UserUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleUserRepository(drizzlePgTransactionManager.txAdapter),
      );
    },
  }),
};

export const registerUserContext = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
  },
) => {
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(userUseCaseProvider.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported UserManagementModule implementation: ${args.db}`);
  }
};
