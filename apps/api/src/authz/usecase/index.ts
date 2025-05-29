import { Result } from "../../shared/result";
import type { TransactionManager } from "../../shared/transaction/types";
import {
  type ResourcePermissionDefaultPolicy,
  ResourceModel,
  ResourcePermissionModel,
  type UserId,
  UserModel,
} from "../domain/model";
import type { PermissionRepository, UserRepository } from "../domain/repository";

export type AuthzUserCaseError =
  | { type: "InvalidInput"; message: string }
  | { type: "RepositoryError"; message: string };

export type ResourceAccess = {
  canRead: boolean;
  canWrite: boolean;
};

export type UserProfile = {
  id: UserId;
  roles?: string[];
  name?: string;
  depertment?: string;
};

export type Resource = {
  id: string;
  type: string;
};

export interface AuthorizationUseCase {
  listUsers: () => Promise<Result<UserId[], AuthzUserCaseError>>;
  getUser: (userId: UserId) => Promise<Result<UserProfile | null, AuthzUserCaseError>>;
  deleteUser: (userId: UserId) => Promise<Result<undefined, AuthzUserCaseError>>;
  createUser: (profile: Omit<UserProfile, "id">) => Promise<Result<UserId, AuthzUserCaseError>>;
  updateUser: (profile: UserProfile) => Promise<Result<undefined, AuthzUserCaseError>>;

  canAccess(
    userId: UserId,
    resources: Record<string, Resource>,
  ): Promise<Result<Record<string, ResourceAccess>, AuthzUserCaseError>>;
  updatePermission: (
    userId: UserId,
    resource: Resource,
    access: Partial<ResourceAccess>,
  ) => Promise<Result<undefined, AuthzUserCaseError>>;
}

export class AuthorizationUseCaseImpl implements AuthorizationUseCase {
  private readonly userRepo: UserRepository;
  private readonly permissionRepo: PermissionRepository;
  private readonly defaultPermissionPolicy: ResourcePermissionDefaultPolicy;
  private readonly transactionManager: TransactionManager;

  constructor(
    transactionManager: TransactionManager,
    userRepo: UserRepository,
    permissionRepo: PermissionRepository,
    defaultPermissionPolicy: ResourcePermissionDefaultPolicy,
  ) {
    this.transactionManager = transactionManager;
    this.userRepo = userRepo;
    this.permissionRepo = permissionRepo;
    this.defaultPermissionPolicy = defaultPermissionPolicy;
  }

  async listUsers(): Promise<Result<UserId[], AuthzUserCaseError>> {
    return this.transactionManager.executeInTx(async (tx) => {
      const users = await this.userRepo.listUsers(tx);
      if (users.success === false) {
        return Result.err({
          type: "RepositoryError",
          message: users.error.message,
        });
      }
      return Result.ok(users.value);
    });
  }

  async getUser(
    userId: UserId,
  ): Promise<
    Result<{ id: UserId; name?: string; depertment?: string } | null, AuthzUserCaseError>
  > {
    const user = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.getUserById(tx, userId);
    });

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
    userProfile: Omit<UserProfile, "id">,
  ): Promise<Result<UserId, AuthzUserCaseError>> {
    const user = UserModel.create(userProfile);
    if (user.success === false) {
      return Result.err({ type: "InvalidInput", message: user.error.message });
    }

    const result = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.saveUser(tx, user.value);
    });

    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(result.value.id);
  }

  async updateUser(userProfile: UserProfile): Promise<Result<undefined, AuthzUserCaseError>> {
    const user = UserModel.fromObject(userProfile);
    if (user.success === false) {
      return Result.err({ type: "InvalidInput", message: user.error.message });
    }

    const result = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.saveUser(tx, user.value);
    });
    if (result.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: result.error.message,
      });
    }
    return Result.ok(undefined);
  }

  async deleteUser(userId: UserId): Promise<Result<undefined, AuthzUserCaseError>> {
    const result = await this.transactionManager.executeInTx(async (tx) => {
      return this.userRepo.deleteUser(tx, userId);
    });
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
    resources: Record<string, Resource>,
  ): Promise<Result<Record<string, ResourceAccess>, AuthzUserCaseError>> {
    const resourceModels: Record<string, ResourceModel> = {};
    for (const [key, res] of Object.entries(resources)) {
      const resourceModel = ResourceModel.fromObject(res);
      if (resourceModel.success === false) {
        return Result.err({
          type: "InvalidInput",
          message: `Invalid resource data for ${key}: ${resourceModel.error.message}`,
        });
      }
      resourceModels[key] = resourceModel.value;
    }

    const { user, permissions } = await this.transactionManager.executeInTx(async (tx) => {
      const permissions = await this.permissionRepo.getPermissions(tx, userId, resourceModels);
      const user = await this.userRepo.getUserById(tx, userId);
      return { user, permissions };
    });

    if (permissions.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: permissions.error.message,
      });
    }
    if (user.success === false) {
      return Result.err({
        type: "RepositoryError",
        message: user.error.message,
      });
    }
    if (!user.value) {
      return Result.err({
        type: "InvalidInput",
        message: `User with ID ${userId} does not exist.`,
      });
    }

    const accesses: Record<string, ResourceAccess> = {};
    for (const [key, res] of Object.entries(resourceModels)) {
      const permission = permissions.value ? permissions.value[key] : null;
      accesses[key] = ResourcePermissionModel.canAccess(
        user.value,
        res,
        permission,
        this.defaultPermissionPolicy,
      );
    }
    return Result.ok(accesses);
  }

  async updatePermission(
    userId: UserId,
    resource: Resource,
    access: { canRead?: boolean; canWrite?: boolean },
  ): Promise<Result<undefined, AuthzUserCaseError>> {
    const resourceModel = ResourceModel.fromObject(resource);
    if (resourceModel.success === false) {
      return Result.err({
        type: "InvalidInput",
        message: `Invalid resource data: ${resourceModel.error.message}`,
      });
    }

    return this.transactionManager.executeInTx(async (tx) => {
      const permissions = await this.permissionRepo.getPermissions(tx, userId, {
        [resource.id]: resourceModel.value,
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

      const result = await this.permissionRepo.savePermission(tx, updatedPermission.value);
      if (result.success === false) {
        return Result.err({
          type: "RepositoryError",
          message: result.error.message,
        });
      }
      return Result.ok(undefined);
    });
  }
}
