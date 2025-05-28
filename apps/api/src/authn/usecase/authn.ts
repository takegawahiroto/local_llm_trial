import { Result } from "../../commons";
import {
  UserId,
  UserModel,
  ResourceModel,
  ResourcePermissionModel,
  ResourcePermissionDefaultPolicy,
} from "../domain/model";
import type { PermissionRepository, UserRepository } from "../domain/repository";

export type AuthorizationUserCaseError =
  | { type: "InvalidInput"; message: string }
  | { type: "RepositoryError"; message: string };

export type ResourceAccess = {
  canRead: boolean;
  canWrite: boolean;
};

export interface AuthorizationUserCase {
  listUsers: () => Promise<Result<UserId[], AuthorizationUserCaseError>>;
  getUser: (
    userId: UserId,
  ) => Promise<
    Result<{ id: UserId; name?: string; depertment?: string } | null, AuthorizationUserCaseError>
  >;
  createUser: (
    name?: string,
    depertment?: string,
  ) => Promise<Result<UserId, AuthorizationUserCaseError>>;
  updateUser: (
    userId: UserId,
    name?: string,
    depertment?: string,
  ) => Promise<Result<undefined, AuthorizationUserCaseError>>;
  deleteUser: (userId: UserId) => Promise<Result<undefined, AuthorizationUserCaseError>>;

  canAccess(
    userId: UserId,
    resources: Record<string, ResourceModel>,
  ): Promise<Result<Record<string, ResourceAccess>, AuthorizationUserCaseError>>;
  updatePermission: (
    userId: UserId,
    resource: ResourceModel,
    access: Partial<ResourceAccess>,
  ) => Promise<Result<undefined, AuthorizationUserCaseError>>;
}

export class AuthorizationUseCaseImpl implements AuthorizationUserCase {
  private readonly userRepo: UserRepository;
  private readonly permissionRepo: PermissionRepository;
  private readonly defaultPermissionPolicy: ResourcePermissionDefaultPolicy;

  constructor(
    userRepo: UserRepository,
    permissionRepo: PermissionRepository,
    defaultPermissionPolicy: ResourcePermissionDefaultPolicy,
  ) {
    this.userRepo = userRepo;
    this.permissionRepo = permissionRepo;
    this.defaultPermissionPolicy = defaultPermissionPolicy;
  }

  async listUsers(): Promise<Result<UserId[], AuthorizationUserCaseError>> {
    const users = await this.userRepo.listUsers();
    if (users.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: users.error.message,
      });
    }
    return Result.ok(users.value);
  }

  async getUser(
    userId: UserId,
  ): Promise<
    Result<{ id: UserId; name?: string; depertment?: string } | null, AuthorizationUserCaseError>
  > {
    const user = await this.userRepo.getUserById(userId);
    if (user.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: user.error.message,
      });
    }

    if (!user.value) {
      return Result.ok(null);
    }

    return Result.ok({
      id: user.value.id,
      name: user.value.name,
      depertment: user.value.depertment,
    });
  }

  async createUser(
    name?: string,
    depertment?: string,
  ): Promise<Result<UserId, AuthorizationUserCaseError>> {
    const user = UserModel.create({ name, depertment });
    if (user.success === false) {
      return Result.err({ type: "InvalidInput", message: user.error.message });
    }

    const result = await this.userRepo.saveUser(user.value);
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(result.value.id);
  }

  async updateUser(
    userId: UserId,
    name?: string,
    depertment?: string,
  ): Promise<Result<undefined, AuthorizationUserCaseError>> {
    const user = UserModel.fromObject({ id: userId, name, depertment });
    if (user.success === false) {
      return Result.err({ type: "InvalidInput", message: user.error.message });
    }

    const result = await this.userRepo.saveUser(user.value);
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(undefined);
  }

  async deleteUser(userId: UserId): Promise<Result<undefined, AuthorizationUserCaseError>> {
    const result = await this.userRepo.deleteUser(userId);
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(undefined);
  }

  async canAccess(
    userId: UserId,
    resource: Record<string, ResourceModel>,
  ): Promise<Result<Record<string, ResourceAccess>, AuthorizationUserCaseError>> {
    const permissions = await this.permissionRepo.getPermissions(userId, resource);
    if (permissions.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: permissions.error.message,
      });
    }

    const accesses: Record<string, ResourceAccess> = {};
    for (const [key, res] of Object.entries(resource)) {
      const permission = permissions.value ? permissions.value[key] : null;
      accesses[key] = ResourcePermissionModel.canAccess(
        res,
        permission,
        this.defaultPermissionPolicy,
      );
    }
    return Result.ok(accesses);
  }

  async updatePermission(
    userId: UserId,
    resource: ResourceModel,
    access: { canRead?: boolean; canWrite?: boolean },
  ): Promise<Result<undefined, AuthorizationUserCaseError>> {
    const permissions = await this.permissionRepo.getPermissions(userId, {
      [resource.id]: resource,
    });
    if (permissions.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: permissions.error.message,
      });
    }

    const updatedPermission = ResourcePermissionModel.update(
      permissions.value ? permissions.value[resource.id] : null,
      access,
    );
    if (updatedPermission.success === false) {
      return Result.err({
        type: "InvalidInput",
        message: updatedPermission.error.message,
      });
    }

    const result = await this.permissionRepo.savePermission(updatedPermission.value);
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(undefined);
  }
}
