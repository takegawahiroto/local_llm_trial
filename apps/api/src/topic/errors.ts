/**
 * Topicコンテキストで使用するエラー定義
 */

// === Topic関連エラー ===

/**
 * トピックのバリデーションエラー
 */
export class TopicValidationError extends Error {
  readonly name = "TopicValidationError";
}

/**
 * トピックが見つからないエラー
 */
export class TopicNotFoundError extends Error {
  readonly name = "TopicNotFoundError";
}

/**
 * トピック操作の権限不足エラー
 */
export class TopicPermissionDeniedError extends Error {
  readonly name = "TopicPermissionDeniedError";
}

/**
 * トピックが既に存在するエラー
 */
export class TopicAlreadyExistsError extends Error {
  readonly name = "TopicAlreadyExistsError";
}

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
