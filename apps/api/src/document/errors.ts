/**
 * Documentコンテキストで使用するエラー定義
 */

// === Document関連エラー ===

/**
 * ドキュメントのバリデーションエラー
 * ファイルサイズ超過、サポートされない形式なども含め違いはメッセージで区別
 */
export class DocumentValidationError extends Error {
  readonly name = "DocumentValidationError";
}

/**
 * ドキュメントが見つからないエラー
 */
export class DocumentNotFoundError extends Error {
  readonly name = "DocumentNotFoundError";
}
