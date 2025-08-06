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

/** ログ出力時のオプション */
export type LogOptions = Error | Record<string, unknown>;

/** ログオブジェクトの型 */
export type LogObject = {
  name: string;
  message: string;
  context?: Record<string, unknown>;
  error?: unknown;
};

/** ロガーインターフェース */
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

let createLoggerFn: (name: string) => Logger = createWinstonLogger;

/**
 * ロガーの作成関数を設定します。
 * エントリポイントの最初で呼び出すことで、ロガー自体を差し替えることができます。
 *
 * @param fn - ロガーを作成する関数
 */
export const setCreateLogger = (fn: (name: string) => Logger) => {
  createLoggerFn = fn;
};

/**
 * 指定された名前のロガーを作成します。
 * ロガーは、トレース、デバッグ、情報、警告、エラーの各レベルでログを出力できます。
 *
 * @param name - ロガーの名前
 * @returns Logger インスタンス
 */
export const createLogger = (name: string): Logger => {
  return createLoggerFn(name);
};

/**
 * 引数をLogObjectに変換、フォーマット
 */
const logObj = (name: string, opts?: LogOptions) => {
  if (opts instanceof Error) {
    return {
      name,
      error: formatError(opts),
    } as LogObject;
  }

  if (typeof opts === "object" && !Array.isArray(opts)) {
    let error = (opts as { error?: unknown }).error;
    if (opts.error instanceof Error) {
      error = formatError(opts.error);
    }
    delete (opts as { error?: unknown }).error; // optsからerrorを削除

    return {
      name,
      error,
      context: opts,
    } as LogObject;
  }
  if (opts === undefined || opts === null) {
    return {
      name,
    } as LogObject;
  }

  console.warn("Invalid log options provided. Expected an Error or an object.", opts);
  return {
    name,
  } as LogObject;
};

/////// 以降特定実装・ライブラリを想定したコード ///////
import winston from "winston";

const formatError = (err: LogObject["error"]): string => {
  if (err === null || err === undefined) {
    return "";
  }
  let msg = "";
  if (err instanceof Error) {
    msg = `Error: ${err.stack}`;
    if (err.cause) {
      msg += `\nCaused by: ${formatError(err.cause)}`;
    }
  } else {
    msg = `Error: ${JSON.stringify(err)}`;
  }
  return msg;
};

const createRootLogger = (logFormat: LogFormat, logLevel: LogLevel): winston.Logger => {
  const format = (() => {
    if (logFormat === "json") {
      return winston.format.combine(winston.format.timestamp(), winston.format.json());
    }
    return winston.format.combine(
      winston.format.timestamp({ format: "HH:mm:ss" }),
      winston.format.colorize(),
      winston.format.printf((x) => {
        let base = `[${x.timestamp}] ${x.level}: ${x.message}`;
        if (x.context && Object.keys(x.context).length > 0) {
          for (const [key, value] of Object.entries(x.context)) {
            base = `${base}\n  ${key}: ${JSON.stringify(value)}`;
          }
        }
        if (x.error) {
          base += x.error;
        }
        return base;
      }),
    );
  })();
  return winston.createLogger({
    format,
    level: logLevel,
    transports: [
      new winston.transports.Console({
        level: logLevel === "trace" ? "silly" : logLevel, // traceはsillyにマッピング
      }),
    ],
  });
};

const captures = new Map<string, LogObject[]>();
let rootLogger: winston.Logger | undefined;

function createWinstonLogger(name: string): Logger {
  if (!rootLogger) {
    rootLogger = createRootLogger(logFormat, logLevel);
  }
  const logger = rootLogger.child({ name });

  if (enableCapture) {
    if (!captures.has(name)) {
      captures.set(name, []);
    }
    return {
      trace: (message, opts) => {
        const logEntry = logObj(name, opts);
        captures.get(name)?.push(logEntry);
        logger.silly(message, logEntry);
      },
      debug: (message, opts) => {
        const logEntry = logObj(name, opts);
        captures.get(name)?.push(logEntry);
        logger.debug(message, logEntry);
      },
      info: (message, opts) => {
        const logEntry = logObj(name, opts);
        captures.get(name)?.push(logEntry);
        logger.info(message, logEntry);
      },
      warn: (message, opts) => {
        const logEntry = logObj(name, opts);
        captures.get(name)?.push(logEntry);
        logger.warn(message, logEntry);
      },
      error: (message, opts) => {
        const logEntry = logObj(name, opts);
        captures.get(name)?.push(logEntry);
        logger.error(message, logEntry);
      },
    };
  }
  return {
    trace: (message, opts) => {
      logger.silly(message, logObj(name, opts));
    },
    debug: (message, opts) => {
      logger.debug(message, logObj(name, opts));
    },
    info: (message, opts) => {
      logger.info(message, logObj(name, opts));
    },
    warn: (message, opts) => {
      logger.warn(message, logObj(name, opts));
    },
    error: (message, opts) => {
      logger.error(message, logObj(name, opts));
    },
  };
}

/** 
キャプチャされたログを取得します。
LOG_CAPTURE環境変数がtrueの場合のみ使用可能です。

@param name - ロガーの名前
@returns キャプチャされたログオブジェクトの配列
@throws {Error} ログキャプチャが有効でない場合
 */
export const getCapturedLogs = (name: string): LogObject[] => {
  if (!enableCapture) {
    throw new Error(
      "Log capture is not enabled. Enable it by setting LOG_CAPTURE=true in environment variables.",
    );
  }
  return captures.get(name) || [];
};

/** キャプチャされたすべてのログをクリアします */
export const resetLoggerCaptures = () => {
  captures.clear();
};
