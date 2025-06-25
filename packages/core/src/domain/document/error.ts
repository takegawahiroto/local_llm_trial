/**
 * Documentコンテキストで使用するエラー定義
 */

import { CustomErrorBase } from "@repo/shared";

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

/**
 * 画像が見つからないエラー
 */
export class ImageNotFoundError extends CustomErrorBase {
  constructor(documentId: string, imagePath: string) {
    super(`Image not found: ${documentId}/${imagePath}`);
    this.name = "ImageNotFoundError";
  }
}

/**
 * 画像ストレージエラー
 */
export class ImageStorageError extends CustomErrorBase {
  constructor(message: string, cause?: Error) {
    super(message);
    this.name = "ImageStorageError";
    this.cause = cause;
  }
}
