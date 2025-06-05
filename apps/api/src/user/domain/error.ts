import { defineCustomError } from "../../shared";

export const UserDomainError = defineCustomError("UserDomainError", {
  ModelValidationError: true,
  UserNotFound: true,
  DatabaseError: true,
} as const);
