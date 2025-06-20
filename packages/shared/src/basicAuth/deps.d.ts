import { type DependencyToken, type TransactionAdapter, type TransactionManager } from "..";
import type { BasicAuthInfoRepository, PasswordPolicy, UserAuthInfo } from "./domain";
import type { DrizzlePgTransaction } from "./infra/drizzle-pg/repository";
import { BasicAuthUseCase, type PasswordHasher } from "./usecase";
export declare const deps: {
    BasicAuthUseCase: DependencyToken<BasicAuthUseCase>;
    BasicAuthInfoRepository: DependencyToken<BasicAuthInfoRepository>;
};
export declare const providers: {
    BasicAuthInfoRepository: {
        fixed: (creds: UserAuthInfo[]) => {
            token: DependencyToken<BasicAuthInfoRepository>;
            provider: import("..").DependencyProvider<BasicAuthInfoRepository, {}>;
        };
        drizzlePg: (adapterToken: DependencyToken<TransactionAdapter<DrizzlePgTransaction>>) => {
            token: DependencyToken<BasicAuthInfoRepository>;
            provider: import("..").DependencyProvider<BasicAuthInfoRepository, {
                adapter: DependencyToken<TransactionAdapter<import("drizzle-orm/pg-core").PgTransaction<import("drizzle-orm/pglite").PgliteQueryResultHKT, Record<string, never>, import("drizzle-orm").ExtractTablesWithRelations<Record<string, never>>> | import("drizzle-orm/pg-core").PgTransaction<import("drizzle-orm/node-postgres").NodePgQueryResultHKT, Record<string, never>, import("drizzle-orm").ExtractTablesWithRelations<Record<string, never>>>>>;
            }>;
        };
    };
    BasicAuthUseCase: (managerToken: DependencyToken<TransactionManager>, config?: ConstructorParameters<typeof BasicAuthUseCase>[0]["config"], passwordPolicy?: PasswordPolicy, passwordHasher?: PasswordHasher) => {
        token: DependencyToken<BasicAuthUseCase>;
        provider: import("..").DependencyProvider<BasicAuthUseCase, {
            transactionManager: DependencyToken<TransactionManager>;
            authInfoRepo: DependencyToken<BasicAuthInfoRepository>;
        }>;
    };
};
