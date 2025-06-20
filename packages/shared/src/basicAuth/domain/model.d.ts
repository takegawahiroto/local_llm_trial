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
export type UserAuthInfo = {
    /** ユーザーID */
    userId: string;
    /** ユーザー名 */
    username: string;
    /** ハッシュ化されたパスワード */
    hashedPassword: string;
    /** ソルト */
    salt: string;
};
/** パスワードポリシー関数の型 */
export type PasswordPolicy = {
    verify: (password: string) => Promise<boolean>;
    description: string;
};
/** パスワードハッシュ化関数の型 */
export type PasswordHasher = (password: string) => Promise<{
    hashedPassword: string;
    salt: string;
}>;
export declare const UserAuthInfo: {
    /**
     * ユーザー認証情報を新規作成
     * @returns ユーザー認証情報
     */
    create: (input: {
        userId: string;
        username: string;
        password: string;
        passwordPolicy: PasswordPolicy;
        hasher: PasswordHasher;
    }) => Promise<UserAuthInfo>;
};
