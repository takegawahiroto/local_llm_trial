// 型エクスポート
export { DocumentId, documentMaxSize } from "./domain/document-model";
export type { DocumentManagementUseCase } from "./usecase/management-usecase";
export type {
  DocumentUploadUseCase,
  DocumentAnalysisQueue,
  DocumentStorage,
  UploadDocumentInput,
  AnalysisResultUpdate,
} from "./usecase/upload-usecase";

// エラークラスをエクスポート
export {
  DocumentValidationError,
  DocumentNotFoundError,
  DocumentAccessDeniedError,
} from "./errors";

// DI用定義のエクスポート
export {
  documentUploadUseCaseProvider,
  documentManagementUseCaseProvider,
  registerDocumentContext,
  registerDocumentUploadUseCase,
  registerDocumentManagementUseCase,
} from "./deps";

// UseCase Portのエクスポート
export { LocalDocumentStorage } from "./infra/storage/local-document-storage";
export { S3DocumentStorage } from "./infra/storage/s3-document-storage";
