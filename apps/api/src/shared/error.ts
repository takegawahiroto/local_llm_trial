/**
 * カスタムエラーの基底クラス
 */
export abstract class CustomErrorBase extends Error {
  name = "CustomErrorBase";
}

/**
 * カスタムエラーをスローするユーティリティ関数
 * @param error - エラーオブジェクト
 * @throws {CustomErrorBase} - カスタムエラーの場合にスロー
 */
export const throwIfCustomError = (error: unknown) => {
  if (error instanceof CustomErrorBase) {
    throw error;
  }
};
