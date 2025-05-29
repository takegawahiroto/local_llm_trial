import { defineDependency, defineImpl } from "../shared/index";
import type { ResourcePermissionDefaultPolicy } from "./domain/model";
import { drizzlePgTransactionManager } from "../shared/transaction/drizzle-pg";

import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";
import { DrizzlePermissionRepository } from "./infra/drizzle-pg/permission-repository";

import { type AuthorizationUseCase, AuthorizationUseCaseImpl } from "./usecase";

/**
 * 認可コンテキストのモジュール定義
 *
 * このモジュールは認可機能に関連する型定義、依存関係の定義、
 * およびユースケースの実装を提供します。
 */

// 型エクスポート
export type { ResourcePermissionDefaultPolicy } from "./domain/model";
export { UserId } from "./domain/model.ts";
export type { Resource, UserProfile, AuthorizationUseCase as UseCase } from "./usecase";

/**
 * 認可コンテキストで使用するプラグイン設定
 */
export type Plugins = {
  /** デフォルト権限ポリシー関数 */
  permissionDefaultPolicy: ResourcePermissionDefaultPolicy;
};

/**
 * プラグイン設定の依存関係トークン
 */
export const plugins = defineDependency<Plugins>("Authz.Plugins");

/**
 * 認可ユースケースの依存関係トークン
 */
const useCaseToken = defineDependency<AuthorizationUseCase>("Authz.UseCase");

/**
 * 認可ユースケースの実装定義
 */
export const useCase = {
  /** ユースケースの依存関係トークン */
  token: useCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるAuthorizationUseCase
   */
  drizzlePg: defineImpl(useCaseToken, {
    dependencies: {
      /** プラグイン設定（デフォルト権限ポリシーを含む） */
      plugins,
      /** DrizzleORM PostgreSQL用トランザクションマネージャー */
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
    },
    factory: ({ plugins, drizzlePgTransactionManager }) => {
      return new AuthorizationUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleUserRepository(drizzlePgTransactionManager.txAdapter),
        new DrizzlePermissionRepository(drizzlePgTransactionManager.txAdapter),
        plugins.permissionDefaultPolicy,
      );
    },
  }),
};
