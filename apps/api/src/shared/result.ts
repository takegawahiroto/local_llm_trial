/**
 * Result型による関数型エラーハンドリング
 * 
 * このモジュールは、例外を投げる代わりに成功・失敗を明示的に表現するResult型を提供します。
 * 
 * 基本的な使用パターン：
 * 
 * 1. 関数の戻り値としてResult型を使用
 *    - 成功時: Result.ok(value) または ok(value)
 *    - 失敗時: Result.err(error) または err(error)
 * 
 * 2. 呼び出し側での結果の処理
 *    - result.success で成功・失敗を判定
 *    - 成功時は result.value でデータにアクセス
 *    - 失敗時は result.error でエラー情報にアクセス
 * 
 * 3. 結果の変換
 *    - Result.map() で成功値を変換
 * 
 * 利点：
 * - エラーハンドリングが強制される（TypeScriptの型チェックにより）
 * - 例外による制御フローの中断を避けられる
 * - エラーの型が明示的になり、どのようなエラーが発生するかが分かりやすい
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
