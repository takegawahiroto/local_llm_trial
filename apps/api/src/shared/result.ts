/**
 * Result型による関数型エラーハンドリング
 *
 * 利点：
 * - エラーハンドリングが強制される（TypeScriptの型チェックにより）
 * - 例外による制御フローの中断を避けられる
 * - エラーの型が明示的になり、どのようなエラーが発生するかが分かりやすい
 *
 * デメリット:
 * - throwを使った外部ライブラリとの統合に注意が必要
 * - コードが若干冗長
 *
 * 例：
 * ```typescript
 * // 関数定義
 * function divide(a: number, b: number): Result<number, string> {
 *   if (b === 0) {
 *     return Result.err("Division by zero");
 *   }
 *   return Result.ok(a / b);
 * }
 *
 * // 使用例
 * const result = divide(10, 2);
 * if (result.success) {
 *   console.log(`Result: ${result.value}`); // Result: 5
 * } else {
 *   console.error(`Error: ${result.error}`);
 * }
 *
 * // 変換例
 * const doubled = Result.map(result, x => x * 2);
 * ```
 */

/**
 * 成功または失敗を表現する型
 *
 * @template T - 成功時の値の型
 * @template E - 失敗時のエラーの型（デフォルトはError）
 */
export type Result<T, E = Error> = { success: true; value: T } | { success: false; error: E };

/**
 * Result型のユーティリティ関数群
 */
export const Result = {
  /**
   * 成功を表すResultを作成
   *
   * @param value - 成功時の値
   * @returns 成功を表すResult
   */
  ok: <T>(value: T): Result<T, never> => ({
    success: true,
    value,
  }),

  /**
   * 失敗を表すResultを作成
   *
   * @param error - エラー情報
   * @returns 失敗を表すResult
   */
  err: <E = Error>(error: E): Result<never, E> => ({
    success: false,
    error,
  }),

  /**
   * 成功時の値を変換
   *
   * Resultが成功の場合のみ変換関数を適用し、失敗の場合はそのまま返します。
   *
   * @param result - 変換対象のResult
   * @param fn - 成功値を変換する関数
   * @returns 変換後のResult
   */
  map: <T, E, U>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> => {
    if (result.success) {
      return Result.ok(fn(result.value));
    }
    return Result.err(result.error);
  },
};

/**
 * 成功を表すResultを作成（短縮形）
 *
 * @param value - 成功時の値
 * @returns 成功を表すResult
 */
export const ok = <T>(value: T): Result<T, never> => ({
  success: true,
  value,
});

/**
 * 失敗を表すResultを作成（短縮形）
 *
 * @param error - エラー情報
 * @returns 失敗を表すResult
 */
export const err = <E = Error>(error: E): Result<never, E> => ({
  success: false,
  error,
});
