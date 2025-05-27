import { Result } from "../../commons";
import { createToken } from "../../di";
import { UserId, UserModel, ResourcePermissionModel, ResourceModel } from "./model";

export const USER_REPOSITORY = createToken<UserRepository>('UserRepository');

export type UserRepositoryError =
  | { type: 'InternalError'; message: string };

export interface UserRepository {
  listUsers: () => Promise<Result<UserId[], UserRepositoryError>>;
  getUserById: (userId: UserId) => Promise<Result<UserModel | null, UserRepositoryError>>;
  saveUser: (user: UserModel) => Promise<Result<UserModel, UserRepositoryError>>;
  deleteUser: (userId: UserId) => Promise<Result<void, UserRepositoryError>>;
}

export type PermissionRepositoryError =
  | { type: 'InternalError'; message: string };

export interface PermissionRepository {
  getPermissions: (userId: UserId, resource: Record<string, ResourceModel>) => Promise<Result<Record<string, ResourcePermissionModel> | null, UserRepositoryError>>;
  savePermission: (permission: ResourcePermissionModel) => Promise<Result<ResourcePermissionModel, UserRepositoryError>>;
}
