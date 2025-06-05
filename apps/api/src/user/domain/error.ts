import { defineCustomError } from "../../shared";

export const UserDomainError = defineCustomError("UserManegementDomainError", {
  ModelValidationError: true,
  UserNotFound: true,
  DatabseError: true,
} as const);
