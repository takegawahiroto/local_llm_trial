/**
 * Chatコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@core/shared";

// === Chat関連エラー ===

/**
 * 対話セッション/メッセージのバリデーションエラー
 * メッセージ長制限、ID形式などの違いはメッセージで区別
 */
export class ChatValidationError extends CustomErrorBase {
  readonly name = "ChatValidationError";
}

/**
 * 対話セッションが見つからないエラー
 */
export class ChatSessionNotFoundError extends CustomErrorBase {
  readonly name = "ChatSessionNotFoundError";
}

/**
 * 対話セッションに対する権限がないエラー
 */
export class ChatSessionPermissionDeniedError extends CustomErrorBase {
  readonly name = "ChatSessionPermissionDeniedError";
}

/**
 * ページが範囲外エラー
 */
export class PageOutOfRangeError extends CustomErrorBase {
  readonly name = "PageOutOfRangeError";
}

/**
 * AIモジュール通信エラー
 */
export class AIModuleCommunicationError extends CustomErrorBase {
  readonly name = "AIModuleCommunicationError";
}

/**
 * メッセージ補正エラー
 */
export class MessageCorrectionError extends CustomErrorBase {
  readonly name = "MessageCorrectionError";
}
