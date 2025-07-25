/**
 * Userコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@pkshatechnology/ags-swe-shared";

/**
 * ユーザーのバリデーションエラー
 */
export class UserValidationError extends CustomErrorBase {}

/**
 * ユーザーが見つからないエラー
 */
export class UserNotFoundError extends CustomErrorBase {}

/**
 * ユーザーが既に存在するエラー
 */
export class UserAlreadyExistsError extends CustomErrorBase {}

/**
 * ユーザー操作の権限不足エラー
 */
export class UserPermissionDeniedError extends CustomErrorBase {}
