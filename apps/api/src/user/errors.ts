/**
 * Userコンテキストで使用するエラー定義
 */

/**
 * ユーザーのバリデーションエラー
 */
export class UserValidationError extends Error {
  readonly name = "UserValidationError";
}

/**
 * ユーザーが見つからないエラー
 */
export class UserNotFoundError extends Error {
  readonly name = "UserNotFoundError";
}

/**
 * ユーザーが既に存在するエラー
 */
export class UserAlreadyExistsError extends Error {
  readonly name = "UserAlreadyExistsError";
}

/**
 * ユーザー操作の権限不足エラー
 */
export class UserPermissionDeniedError extends Error {
  readonly name = "UserPermissionDeniedError";
}
