/**
 * カスタムエラーの基底クラス
 */
export abstract class CustomErrorBase extends Error {
  constructor(message: string, { cause }: { cause?: unknown } = {}) {
    super(message, { cause });

    // サブクラスの名前を name プロパティに設定します。
    this.name = new.target.name;

    // V8エンジン（Node.js, Chromeなど）でスタックトレースを正しくキャプチャするためのおまじないです。
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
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
