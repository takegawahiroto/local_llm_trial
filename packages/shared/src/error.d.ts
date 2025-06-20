/**
 * カスタムエラーの基底クラス
 */
export declare abstract class CustomErrorBase extends Error {
    constructor(message: string, { cause }?: {
        cause?: unknown;
    });
}
/**
 * カスタムエラーをスローするユーティリティ関数
 * @param error - エラーオブジェクト
 * @throws {CustomErrorBase} - カスタムエラーの場合にスロー
 */
export declare const throwIfCustomError: (error: unknown) => void;
