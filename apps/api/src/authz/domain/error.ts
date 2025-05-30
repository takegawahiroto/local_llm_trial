import { defineCustomError } from "../../shared/error";

export const AuthzDomainError = defineCustomError("AuthzDomainError", {
  ModelValidationError: true,
  UserNotFound: true,
  DatabseError: true,
} as const);
