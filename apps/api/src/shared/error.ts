/**
 * コード付きカスタムエラークラス
 *
 * エラーコードとコンテキスト情報を持つカスタムエラーの基底クラス。
 * 型安全なエラーコードとチェーン可能なコンテキスト追加機能を提供します。
 *
 * **注意**: 直接このクラスを使用するのではなく、`defineCustomError`関数を使用することを推奨
 *
 * @template Code エラーコードの型
 * @see {@link defineCustomError} 型安全なカスタムエラークラスの定義方法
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
  constructor(message: string, code: Code, options?: { cause?: unknown }) {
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
   */
  addContext(key: string, value: string): this {
    this.context[key] = value;
    return this;
  }
}

/**
 * 型安全なカスタムエラークラスを定義するファクトリ関数
 * 指定されたエラーコードを利用するCustomErrorのサブクラスを生成します。
 *
 * @template Codes エラーコードの定義オブジェクトの型
 * @param name エラークラスの名前
 * @param codes エラーコードの定義オブジェクト
 * @returns CustomErrorのサブクラス
 *
 * @example
 * ```typescript
 * // エラー名と利用可能なエラーコードを定義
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
