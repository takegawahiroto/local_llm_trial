/**
 * コード付きカスタムエラークラス
 * 
 * エラーコードとコンテキスト情報を持つカスタムエラーの基底クラス。
 * 型安全なエラーコードとチェーン可能なコンテキスト追加機能を提供します。
 * 
 * @template Code エラーコードの型
 * 
 * @example
 * ```typescript
 * // 基本的な使用方法
 * const error = new CustomError("ユーザーが見つかりません", "USER_NOT_FOUND");
 * 
 * // コンテキスト情報を追加
 * const errorWithContext = new CustomError("データベースエラー", "DB_ERROR")
 *   .addContext("table", "users")
 *   .addContext("operation", "select");
 * 
 * // 原因となったエラーを含める
 * const wrappedError = new CustomError("処理に失敗しました", "PROCESS_FAILED", {
 *   cause: originalError
 * });
 * ```
 */
export class CustomError<Code> extends Error {
  /** エラーコード */
  public readonly code: Code;
  /** エラーのコンテキスト情報 */
  public readonly context: Record<string, string> = {};

  /**
   * CustomErrorのコンストラクタ
   * 
   * @param message エラーメッセージ
   * @param code エラーコード
   * @param options オプション設定
   * @param options.cause 原因となったエラー
   */
  constructor(message: string, code: Code, options?: { cause?: Error }) {
    super(message, options);
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype); // restore prototype chain
  }

  /**
   * エラーにコンテキスト情報を追加
   * 
   * メソッドチェーンが可能で、複数のコンテキスト情報を連続して追加できます。
   * 
   * @param key コンテキストのキー
   * @param value コンテキストの値
   * @returns このインスタンス（メソッドチェーン用）
   * 
   * @example
   * ```typescript
   * const error = new CustomError("エラーが発生しました", "GENERIC_ERROR")
   *   .addContext("userId", "12345")
   *   .addContext("action", "updateProfile");
   * ```
   */
  addContext(key: string, value: string): this {
    this.context[key] = value;
    return this;
  }
}

/**
 * 型安全なカスタムエラークラスを定義するファクトリ関数
 * 
 * 指定されたエラーコード群に対して型安全なカスタムエラークラスを生成します。
 * 生成されたクラスは静的なcodesプロパティを持ち、TypeScriptの型チェックと
 * IDEの補完機能を活用できます。
 * 
 * @template Codes エラーコードの定義オブジェクトの型
 * @param name エラークラスの名前
 * @param codes エラーコードの定義オブジェクト
 * @returns 型安全なカスタムエラークラス
 * 
 * @example
 * ```typescript
 * // エラーコードを定義
 * const UserError = defineCustomError("UserError", {
 *   USER_NOT_FOUND: true,
 *   INVALID_EMAIL: true,
 *   DUPLICATE_USERNAME: true,
 * } as const);
 * 
 * // 型安全にエラーを作成
 * const error1 = new UserError("ユーザーが見つかりません", UserError.codes.USER_NOT_FOUND);
 * const error2 = new UserError("無効なメールアドレスです", UserError.codes.INVALID_EMAIL);
 * 
 * // エラーハンドリング
 * try {
 *   // 何らかの処理
 * } catch (error) {
 *   if (error instanceof UserError) {
 *     switch (error.code) {
 *       case UserError.codes.USER_NOT_FOUND:
 *         // ユーザー未発見の処理
 *         break;
 *       case UserError.codes.INVALID_EMAIL:
 *         // 無効メールの処理
 *         break;
 *     }
 *   }
 * }
 * ```
 */
export const defineCustomError = <Codes extends Record<string, true>>(
  name: string,
  codes: Codes,
) => {
  class CustomErrorClass extends CustomError<keyof Codes> {
    /** 定義されたエラーコードの静的プロパティ */
    static readonly codes: { [P in keyof Codes]: P } = Object.fromEntries(
      Object.keys(codes).map((key) => [key, key]),
    ) as { [P in keyof Codes]: P };
    /** エラークラスの名前 */
    readonly name = name;
  }

  return CustomErrorClass;
};
