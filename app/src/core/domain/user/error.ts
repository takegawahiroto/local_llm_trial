/**
 * Userコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@shared/error";

/**
 * ユーザーのバリデーションエラー
 */
export class UserValidationError extends CustomErrorBase {
  readonly name = "UserValidationError";
}

/**
 * ユーザーが見つからないエラー
 */
export class UserNotFoundError extends CustomErrorBase {
  readonly name = "UserNotFoundError";
}

/**
 * ユーザーが既に存在するエラー
 */
export class UserAlreadyExistsError extends CustomErrorBase {
  readonly name = "UserAlreadyExistsError";
}

/**
 * ユーザー操作の権限不足エラー
 */
export class UserPermissionDeniedError extends CustomErrorBase {
  readonly name = "UserPermissionDeniedError";
}
