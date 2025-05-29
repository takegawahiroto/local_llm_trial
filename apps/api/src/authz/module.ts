import { defineDependency, defineImpl } from "../shared/index";
import type { ResourcePermissionDefaultPolicy } from "./domain/model";
import { drizzlePgTransactionManager } from "../shared/transaction/drizzle-pg";

import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";
import { DrizzlePermissionRepository } from "./infra/drizzle-pg/permission-repository";

import { type AuthorizationUseCase, AuthorizationUseCaseImpl } from "./usecase";

export type { ResourcePermissionDefaultPolicy } from "./domain/model";
export { UserId } from "./domain/model.ts";
export type { Resource, UserProfile, AuthorizationUseCase as UseCase } from "./usecase";

export type Plugins = {
  permissionDefaultPolicy: ResourcePermissionDefaultPolicy;
};

export const plugins = defineDependency<Plugins>("Authz.Plugins");

const useCaseToken = defineDependency<AuthorizationUseCase>("Authz.UseCase");

export const useCase = {
  token: useCaseToken,
  drizzlePg: defineImpl(useCaseToken, {
    dependencies: {
      plugins,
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
