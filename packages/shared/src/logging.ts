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
  error?: unknown;
};

/**
 * ログオブジェクトの型
 */
export type LogObject = {
  name: string;
  message: string;
  context?: Record<string, unknown>;
  error?:
    | unknown
    | {
        name: string;
        message: string;
        stack?: string;
      };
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

const logLevel = (() => {
  if (process.env.LOG_LEVEL === "trace") {
    return "trace";
  }
  if (process.env.LOG_LEVEL === "debug") {
    return "debug";
  }
  if (process.env.LOG_LEVEL === "info") {
    return "info";
  }
  if (process.env.LOG_LEVEL === "warn") {
    return "warn";
  }
  if (process.env.LOG_LEVEL === "error") {
    return "error";
  }
  if (process.env.LOG_LEVEL !== undefined) {
    console.warn("Unsupported log level. Defaulting to info.");
  }
  return "info";
})();

const logFormat: LogFormat = (() => {
  if (process.env.LOG_FORMAT === "dev") {
    return "dev";
  }
  if (process.env.LOG_FORMAT !== undefined) {
    console.warn("Unsupported log format. Defaulting to json.");
  }
  return "json";
})();

const enableCapture = (() => {
  if (process.env.LOG_CAPTURE === "true") {
    return true;
  }
  if (process.env.LOG_CAPTURE !== undefined) {
    console.warn("Unsupported log capture setting. Defaulting to false.");
  }
  return false;
})();

/////// 以降特定実装・ライブラリを想定したコード ///////
import winston from "winston";

const logObj = (name: string, message: string, opts?: LogOptions) => {
  const obj: Record<string, unknown> = {
    name,
    message,
    context: opts?.context || {},
  };
  if (opts?.error instanceof Error) {
    obj.error = {
      name: opts.error.name,
      message: opts.error.message,
      stack: opts.error.stack,
    };
  } else if (opts?.error !== undefined) {
    obj.error = opts.error; // 文字列やその他の型もそのまま格納
  }
  return obj as LogObject;
};

const captures = new Map<string, LogObject[]>();

let rootLogger: winston.Logger | undefined;

export const createLogger = (name: string): Logger => {
  if (!rootLogger) {
    const format = (() => {
      if (logFormat === "json") {
        return winston.format.combine(winston.format.timestamp(), winston.format.json());
      }
      return winston.format.combine(
        winston.format.colorize(),
        winston.format.timestamp({ format: "HH:mm:ss" }),
        winston.format.printf((x) => {
          let base = `[${x.timestamp}] ${x.level}: ${x.message}`;
          if (x.context && Object.keys(x.context).length > 0) {
            for (const [key, value] of Object.entries(x.context)) {
              base = `${base}\n${key}: ${JSON.stringify(value)}`;
            }
          }
          if ((x.error as any)?.name) {
            const err = x.error as { name: string; message: string; stack?: string };
            base = `${base}\nError: ${err.stack || "No stack trace available"}`;
          } else if (x.error) {
            base = `${base}\nError: ${JSON.stringify(x.error)}`;
          }
          return base;
        }),
      );
    })();
    rootLogger = winston.createLogger({
      format,
      level: logLevel,
      transports: [
        new winston.transports.Console({
          level: logLevel === "trace" ? "silly" : logLevel, // traceはsillyにマッピング
        }),
      ],
    });
  }
  const logger = rootLogger.child({ name });

  if (enableCapture) {
    if (!captures.has(name)) {
      captures.set(name, []);
    }
    return {
      trace: (message, opts) => {
        const logEntry = logObj(name, message, opts);
        captures.get(name)?.push(logEntry);
        logger.silly(logEntry);
      },
      debug: (message, opts) => {
        const logEntry = logObj(name, message, opts);
        captures.get(name)?.push(logEntry);
        logger.debug(logEntry);
      },
      info: (message, opts) => {
        const logEntry = logObj(name, message, opts);
        captures.get(name)?.push(logEntry);
        logger.info(logEntry);
      },
      warn: (message, opts) => {
        const logEntry = logObj(name, message, opts);
        captures.get(name)?.push(logEntry);
        logger.warn(logEntry);
      },
      error: (message, opts) => {
        const logEntry = logObj(name, message, opts);
        captures.get(name)?.push(logEntry);
        logger.error(logEntry);
      },
    };
  }
  return {
    trace: (message, opts) => {
      logger.silly(logObj(name, message, opts));
    },
    debug: (message, opts) => {
      logger.debug(logObj(name, message, opts));
    },
    info: (message, opts) => {
      logger.info(logObj(name, message, opts));
    },
    warn: (message, opts) => {
      logger.warn(logObj(name, message, opts));
    },
    error: (message, opts) => {
      logger.error(logObj(name, message, opts));
    },
  };
};

export const getCapturedLogs = (name: string): LogObject[] => {
  if (!enableCapture) {
    throw new Error(
      "Log capture is not enabled. Enable it by setting LOG_CAPTURE=true in environment variables.",
    );
  }
  return captures.get(name) || [];
};

export const resetLoggerCaptures = () => {
  captures.clear();
};
