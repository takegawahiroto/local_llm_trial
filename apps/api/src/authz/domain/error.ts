import { defineCustomError } from "../../shared";

export const AuthzDomainError = defineCustomError("AuthzDomainError", {
  ModelValidationError: true,
  UserNotFound: true,
  DatabseError: true,
} as const);
