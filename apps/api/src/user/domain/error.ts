import { defineCustomError } from "@api/shared";

export const UserDomainError = defineCustomError("UserDomainError", {
  ModelValidationError: true,
  UserNotFound: true,
  DatabaseError: true,
} as const);
