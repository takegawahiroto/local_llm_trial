/**
 * Chatコンテキストで使用するエラー定義
 */

// === Chat関連エラー ===

/**
 * 対話セッション/メッセージのバリデーションエラー
 * メッセージ長制限、ID形式などの違いはメッセージで区別
 */
export class ChatValidationError extends Error {
  readonly name = "ChatValidationError";
}

/**
 * 対話セッションが見つからないエラー
 */
export class ChatSessionNotFoundError extends Error {
  readonly name = "ChatSessionNotFoundError";
}

/**
 * 対話セッションに対する権限がないエラー
 */
export class ChatSessionPermissionDeniedError extends Error {
  readonly name = "ChatSessionPermissionDeniedError";
}

/**
 * ページが範囲外エラー
 */
export class PageOutOfRangeError extends Error {
  readonly name = "PageOutOfRangeError";
}

/**
 * AIモジュール通信エラー
 */
export class AIModuleCommunicationError extends Error {
  readonly name = "AIModuleCommunicationError";
}

/**
 * メッセージ補正エラー
 */
export class MessageCorrectionError extends Error {
  readonly name = "MessageCorrectionError";
}