/**
 * loggingモジュール
 *
 * アーキテクチャ上の判断事項
 * - 利用側はグローバルなLoggerManagerを通じてLoggerを取得し使用する。
 *   - 隠れた依存となるが、すべての箇所でDIを行うのは非常に冗長になるため、パッケージレベルで静的にLoggerを取得し、利用する方式とする
 * - Loggerの設定は環境変数経由のみで行う。
 *   - 初期化順序の問題が発生しないため
 * - ログをファイルに出力するような機能は持たない。
 *   - AWS等で運用する場合、ファイル出力は使わないため
 */
/**
 * ログ出力時のオプション
 */
export type LogOptions = {
    context?: Record<string, unknown>;
    error?: Error;
};
/**
 * ログオブジェクトの型
 */
export type LogObject = {
    name: string;
    message: string;
    context?: Record<string, unknown>;
    error?: Error;
};
export interface Logger {
    /**
     * トレースレベルのログ出力
     * @param message - ログメッセージ
     * @param opts - ログオプション
     */
    trace(message: string, opts?: LogOptions): void;
    /**
     * デバッグログ出力
     * @param message - ログメッセージ
     * @param opts - ログオプション
     */
    debug(message: string, opts?: LogOptions): void;
    /**
     * 情報ログ出力
     * @param message - ログメッセージ
     * @param opts - ログオプション
     */
    info(message: string, opts?: LogOptions): void;
    /**
     * 警告ログ出力
     * @param message - ログメッセージ
     * @param opts - ログオプション
     */
    warn(message: string, opts?: LogOptions): void;
    /**
     * エラーログ出力
     * @param message - ログメッセージ
     * @param opts - ログオプション
     */
    error(message: string, opts?: LogOptions): void;
}
/** ログレベルを表す型 */
export type LogLevel = "debug" | "info" | "warn" | "error" | "trace";
/** ログフォーマット */
export type LogFormat = "json" | "dev";
export declare const createLogger: (name: string) => Logger;
export declare const getCapturedLogs: (name: string) => LogObject[];
export declare const resetLoggerCaptures: () => void;
