/**
 * Documentコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@pkshatechnology/onion-shared";

/**
 * ドキュメントのバリデーションエラー
 * ファイルサイズ超過、サポートされない形式なども含め違いはメッセージで区別
 */
export class DocumentValidationError extends CustomErrorBase {}

/**
 * ドキュメントが見つからないエラー
 */
export class DocumentNotFoundError extends CustomErrorBase {}

/**
 * ドキュメントへのアクセス権限がないエラー
 */
export class DocumentAccessDeniedError extends CustomErrorBase {}
