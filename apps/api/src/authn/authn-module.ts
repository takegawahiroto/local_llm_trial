import { defineDependency, defineImpl } from "../di";
import { DrizzleUserRepository } from "./infra/drizzle/user-repository";
import { DrizzlePermissionRepository } from "./infra/drizzle/permission-repository";
import { type AuthorizationUserCase, AuthorizationUseCaseImpl } from "./usecase/authn.ts";
import type { ResourcePermissionDefaultPolicy } from "./domain/model";
import { createPgliteDatabase } from "./infra/drizzle/database";

export type Config = {
  database: { type: "drizzle-pglite" } | { type: "drizzle-postgres"; databaseUrl: string };
  urcePermissionDefaultPolicy;
};

export const Config = defineDependency<Config>("Authn.Config");

export const UseCase = defineImpl(defineDependency<AuthorizationUserCase>("Authn.Usecase"), {
  dependencies: { Config },
  factory: ({ Config }) => {
    const drizzleDatabase = (() => {
      switch (Config.database.type) {
        case "drizzle-pglite":
          return createPgliteDatabase();
        case "drizzle-postgres":
          return createPgliteDatabase(Config.database.databaseUrl);
        default:
          throw new Error("Unsupported database type");
      }
    })();

    return new AuthorizationUseCaseImpl(
      new DrizzleUserRepository(drizzleDatabase),
      new DrizzlePermissionRepository(drizzleDatabase),
      Config.permissionDefaultPolicy,
    );
  },
});
