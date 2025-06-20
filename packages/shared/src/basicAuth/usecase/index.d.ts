import type { TransactionManager } from "../../";
import { type BasicAuthInfoRepository } from "../domain";
import type { PasswordPolicy } from "../domain/model";
export type AuthResult = {
    /** 認証成功/失敗フラグ */
    isAuthenticated: true;
    /** 認証されたユーザーid */
    userId: string;
    /** 認証されたユーザー名 */
    username: string;
} | {
    /** 認証成功/失敗フラグ */
    isAuthenticated: false;
};
export interface PasswordHasher {
    /**
     * パスワードをハッシュ化
     *
     * @param password - ハッシュ化するパスワード
     * @returns ハッシュ化されたパスワードのPromise
     */
    hashPassword: (password: string) => Promise<{
        hashedPassword: string;
        salt: string;
    }>;
    /**
     * パスワードを検証
     *
     * @param hashedPassword - ハッシュ化されたパスワード
     * @param salt - ソルト
     * @param password - 検証するパスワード
     * @returns パスワードが一致するかどうかのPromise
     */
    verify: (hashedPassword: string, salt: string, password: string) => Promise<boolean>;
}
export declare const minimum8CharsPasswordPolicy: PasswordPolicy;
export declare const argon2PasswordHasher: PasswordHasher;
export interface BasicAuthUseCaseDeps {
    transactionManager: TransactionManager;
    basicAuthInfoRepo: BasicAuthInfoRepository;
    passwordPolicy: PasswordPolicy;
    passwordHasher: PasswordHasher;
    config?: {
        enableCache?: boolean;
        cacheTtl?: number;
        cacheMaxSize?: number;
    };
}
export declare class BasicAuthUseCase {
    private readonly txManager;
    private readonly passwordPolicy;
    private readonly passwordHasher;
    private readonly basicAuthInfoRepo;
    private readonly cacheEnabled;
    private readonly cache;
    /**
     * コンストラクタ
     *
     * ユースケースの実行に必要な依存関係を受け取り、
     * インスタンスを初期化します。
     *
     * @param basicAuthRepo - ユーザー認証情報リポジトリ
     */
    constructor(deps: BasicAuthUseCaseDeps);
    authenticateUser(username: string, password: string): Promise<AuthResult>;
    registerUserAuthInfo(userId: string, username: string, password: string): Promise<void>;
}
