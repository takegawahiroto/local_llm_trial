/**
 * Chatコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@pkshatechnology/onion-shared";

// === Chat関連エラー ===

/**
 * 対話セッション/メッセージのバリデーションエラー
 * メッセージ長制限、ID形式などの違いはメッセージで区別
 */
export class ChatValidationError extends CustomErrorBase {}

/**
 * 対話セッションが見つからないエラー
 */
export class ChatSessionNotFoundError extends CustomErrorBase {}

/**
 * 対話セッションに対する権限がないエラー
 */
export class ChatSessionPermissionDeniedError extends CustomErrorBase {}

/**
 * ページが範囲外エラー
 */
export class PageOutOfRangeError extends CustomErrorBase {}

/**
 * メッセージ補正エラー
 */
export class MessageCorrectionError extends CustomErrorBase {}
