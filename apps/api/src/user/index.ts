// 型エクスポート
export { UserId } from "./domain/model";
export type { Resource, UserProfile, UserUseCase } from "./usecase";

// エラークラスをエクスポート
export {
  UserValidationError,
  UserNotFoundError,
  UserAlreadyExistsError,
  UserPermissionDeniedError,
} from "./errors";

export {
  registerUserContext,
  userUseCase,
} from "./deps";
