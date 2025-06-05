import { defineCustomError } from "../../shared";

export const TopicDomainError = defineCustomError("TopicDomainError", {
  ModelValidationError: true,
  TopicNotFound: true,
  DatabaseError: true,
} as const);

export const DocumentDomainError = defineCustomError("DocumentDomainError", {
  ModelValidationError: true,
  DocumentNotFound: true,
  FileSizeExceeded: true,
  UnsupportedFileType: true,
  DatabaseError: true,
} as const);
