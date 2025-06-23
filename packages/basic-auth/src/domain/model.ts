export type AuthResult =
  | {
      /** 認証成功/失敗フラグ */
      isAuthenticated: true;

      /** 認証されたユーザーid */
      userId: string;

      /** 認証されたユーザー名 */
      username: string;
    }
  | {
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
export type PasswordHasher = (
  password: string,
) => Promise<{ hashedPassword: string; salt: string }>;

export const UserAuthInfo = {
  /**
   * ユーザー認証情報を新規作成
   * @returns ユーザー認証情報
   */
  create: async (input: {
    userId: string;
    username: string;
    password: string;
    passwordPolicy: PasswordPolicy;
    hasher: PasswordHasher;
  }): Promise<UserAuthInfo> => {
    const { userId, username, password, passwordPolicy, hasher } = input;

    // パスワードポリシーの検証
    if (!(await passwordPolicy.verify(password))) {
      throw new Error("Password does not meet policy requirements.");
    }

    const { hashedPassword, salt } = await hasher(password);
    // パスワードのハッシュ化
    return {
      userId,
      username,
      hashedPassword,
      salt,
    };
  },
};
