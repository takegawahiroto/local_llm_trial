import { defineDependency, defineProvider, type DIContainer } from "../shared/index";
import {
  drizzlePgDatabase,
  type DrizzlePgDatabase,
  drizzlePgTransactionManager,
} from "../shared/transaction/drizzle-pg";

import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";

import { type UserUseCase, UserUseCaseImpl } from "./usecase";

/**
 * 認可コンテキストのモジュール定義
 *
 * このモジュールは認可機能に関連する型定義、依存関係の定義、
 * およびユースケースの実装を提供します。
 */

// 型エクスポート
export { UserId } from "./domain/model.ts";
export type { Resource, UserProfile, UserUseCase as UseCase } from "./usecase";

/**
 * 認可ユースケースの依存関係トークン
 */
const useCaseToken = defineDependency<UserUseCase>("Authz.UseCase");

/**
 * 認可ユースケースの実装定義
 */
export const useCase = {
  /** ユースケースの依存関係トークン */
  token: useCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるAuthorizationUseCase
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

export const registerUserManegementModule = (
  container: DIContainer,
  args: {
    impl: { type: "drizzlePg" };
  },
) => {
  switch (args.impl.type) {
    case "drizzlePg":
      container.registerProvider(useCase.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported UserManegementModule implementation: ${args.impl}`);
  }
};
