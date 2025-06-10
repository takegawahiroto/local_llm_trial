// 型エクスポート
export { DocumentId } from "./domain/document-model";
export type { DocumentManagementUseCase } from "./usecase/document-management-usecase.ts";
export type {
  DocumentUploadUseCase,
  DocumentAnalysisQueue,
  DocumentStorage,
  UploadDocumentInput,
  AnalysisResultUpdate,
} from "./usecase/document-upload-usecase.ts";

// エラークラスをエクスポート
export {
  DocumentValidationError,
  DocumentNotFoundError,
} from "./errors";

// DI用定義のエクスポート
export {
  documentUploadUseCase,
  documentManagementUseCase,
  registerDocumentContext,
  registerDocumentUploadUseCase,
  registerDocumentManagementUseCase,
} from "./deps";

export { LocalDocumentStorage } from "./infra/storage/local-document-storage";
export { S3DocumentStorage } from "./infra/storage/s3-document-storage";
