import { type DIContainer, defineDependency, defineProvider } from "@api/shared";
import { drizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";

import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";

import { type UserUseCase, UserUseCaseImpl } from "./usecase";

/**
 * ユーザー管理コンテキストのモジュール定義
 *
 * このモジュールはユーザー管理機能に関連する型定義、依存関係の定義、
 * およびユースケースの実装を提供します。
 */

// 型エクスポート
export { UserId } from "./domain/model";
export type { Resource, UserProfile, UserUseCase as UseCase } from "./usecase";

// エラークラスをエクスポート
export {
  UserValidationError,
  UserNotFoundError,
  UserAlreadyExistsError,
  UserPermissionDeniedError,
} from "./errors";

/**
 * ユーザー管理ユースケースの依存関係トークン
 */
const useCaseToken = defineDependency<UserUseCase>("User.UseCase");

/**
 * ユーザー管理ユースケースの実装定義
 */
export const userUseCase = {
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

export const registerUserManagementModule = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
  },
) => {
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(userUseCase.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported UserManagementModule implementation: ${args.db}`);
  }
};
