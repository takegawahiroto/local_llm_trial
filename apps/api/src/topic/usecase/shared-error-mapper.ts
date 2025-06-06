import { defineCustomError } from "@api/shared";
import { DocumentDomainError, TopicDomainError } from "../domain/error";

/**
 * 共通ユースケースエラーコード
 */
export const CommonUseCaseErrorCodes = {
  // Resource errors
  TopicNotFound: true,
  DocumentNotFound: true,
  
  // Validation errors
  ValidationError: true,
  FileSizeExceeded: true,
  UnsupportedFileType: true,
  
  // Permission errors
  PermissionDenied: true,
  
  // System errors
  FileUploadError: true,
  DatabaseError: true,
  InternalError: true,
} as const;

/**
 * ドメインエラーからユースケースエラーへのマッピング設定
 */
export interface ErrorMappingConfig<TUseCaseError> {
  useCaseErrorClass: new (message: string, code: any, options?: { cause?: unknown }) => TUseCaseError;
  customMappings?: Partial<Record<string, { code: string; message?: string }>>;
}

/**
 * ドメインエラーマッパー - ドメインエラーをユースケースエラーに変換
 */
export class DomainErrorMapper<TUseCaseError> {
  constructor(private config: ErrorMappingConfig<TUseCaseError>) {}

  mapError(err: unknown): TUseCaseError {
    const { useCaseErrorClass, customMappings = {} } = this.config;

    // Already a usecase error
    if (err instanceof this.config.useCaseErrorClass) {
      return err;
    }

    // Document domain errors
    if (err instanceof DocumentDomainError) {
      return this.mapDocumentDomainError(err, useCaseErrorClass, customMappings);
    }

    // Topic domain errors
    if (err instanceof TopicDomainError) {
      return this.mapTopicDomainError(err, useCaseErrorClass, customMappings);
    }

    // Unknown error
    return new useCaseErrorClass(
      "An unexpected error occurred",
      "InternalError" as any,
      { cause: err }
    );
  }

  private mapDocumentDomainError(
    err: InstanceType<typeof DocumentDomainError>,
    UseCaseErrorClass: ErrorMappingConfig<TUseCaseError>["useCaseErrorClass"],
    customMappings: ErrorMappingConfig<TUseCaseError>["customMappings"]
  ): TUseCaseError {
    const errorCode = err.code;
    const customMapping = customMappings?.[errorCode];

    switch (errorCode) {
      case DocumentDomainError.codes.FileSizeExceeded:
        return new UseCaseErrorClass(
          customMapping?.message || `File size exceeds the limit: ${err.message}`,
          (customMapping?.code || "ValidationError") as any,
          { cause: err }
        );
      
      case DocumentDomainError.codes.UnsupportedFileType:
        return new UseCaseErrorClass(
          customMapping?.message || `Unsupported file type: ${err.message}`,
          (customMapping?.code || "ValidationError") as any,
          { cause: err }
        );
      
      case DocumentDomainError.codes.ModelValidationError:
        return new UseCaseErrorClass(
          customMapping?.message || "Invalid document data",
          (customMapping?.code || "ValidationError") as any,
          { cause: err }
        );
      
      case DocumentDomainError.codes.DocumentNotFound:
        return new UseCaseErrorClass(
          customMapping?.message || "Document not found",
          (customMapping?.code || "DocumentNotFound") as any,
          { cause: err }
        );
      
      case DocumentDomainError.codes.DatabaseError:
        return new UseCaseErrorClass(
          customMapping?.message || "Database operation failed",
          (customMapping?.code || "DatabaseError") as any,
          { cause: err }
        );
      
      default:
        return new UseCaseErrorClass(
          "Document domain error occurred",
          "InternalError" as any,
          { cause: err }
        );
    }
  }

  private mapTopicDomainError(
    err: InstanceType<typeof TopicDomainError>,
    UseCaseErrorClass: ErrorMappingConfig<TUseCaseError>["useCaseErrorClass"],
    customMappings: ErrorMappingConfig<TUseCaseError>["customMappings"]
  ): TUseCaseError {
    const errorCode = err.code;
    const customMapping = customMappings?.[errorCode];

    switch (errorCode) {
      case TopicDomainError.codes.ModelValidationError:
        return new UseCaseErrorClass(
          customMapping?.message || "Invalid topic data",
          (customMapping?.code || "ValidationError") as any,
          { cause: err }
        );
      
      case TopicDomainError.codes.TopicNotFound:
        return new UseCaseErrorClass(
          customMapping?.message || "Topic not found",
          (customMapping?.code || "TopicNotFound") as any,
          { cause: err }
        );
      
      case TopicDomainError.codes.DatabaseError:
        return new UseCaseErrorClass(
          customMapping?.message || "Database operation failed",
          (customMapping?.code || "DatabaseError") as any,
          { cause: err }
        );
      
      default:
        return new UseCaseErrorClass(
          "Topic domain error occurred",
          "InternalError" as any,
          { cause: err }
        );
    }
  }
}

/**
 * 汎用ユースケースエラー作成ヘルパー
 */
export function createUseCaseError<T extends Record<string, true>>(
  name: string,
  codes: T
) {
  return defineCustomError(name, codes);
}