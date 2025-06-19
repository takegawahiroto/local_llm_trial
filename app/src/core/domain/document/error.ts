/**
 * Documentコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@shared/error";

/**
 * ドキュメントのバリデーションエラー
 * ファイルサイズ超過、サポートされない形式なども含め違いはメッセージで区別
 */
export class DocumentValidationError extends CustomErrorBase {
  readonly name = "DocumentValidationError";
}

/**
 * ドキュメントが見つからないエラー
 */
export class DocumentNotFoundError extends CustomErrorBase {
  readonly name = "DocumentNotFoundError";
}

/**
 * ドキュメントへのアクセス権限がないエラー
 */
export class DocumentAccessDeniedError extends CustomErrorBase {
  readonly name = "DocumentAccessDeniedError";
}
