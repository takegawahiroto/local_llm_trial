import { z } from 'zod';
import { Result } from '../../commons';
import { createToken } from '../../di';

/** UserID Value Object */
export type UserId = z.infer<typeof userIdSchema>;

/** ブランド型用のユニークシンボル宣言 */
declare const userIdBrand: unique symbol;

/** UserIDのスキーマ定義, ブランド型としているため、型システム上ではstringと区別される */
const userIdSchema = z.string().min(1, 'User ID cannot be empty').brand<typeof userIdBrand>();

/** UserId Value Objectに関する操作 */
export const UserId = {
  fromString: (id: string): Result<UserId> => {
    const validation = userIdSchema.safeParse(id);
    if (!validation.success) {
      return Result.err(new Error(`Invalid User ID: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },
}

/** User Model */
export type UserModel = Readonly<z.infer<typeof userModelSchema>>;

/** UserModelの入力型: ブランドなしのオブジェクト */
export type UserModelInput = z.input<typeof userModelSchema>;

/** ブランド型のユニークシンボル宣言 */
declare const userModelBrand: unique symbol;

/** UserModelのスキーマ定義 */
const userModelSchema = z.object({
  id: userIdSchema,
  name: z.string().min(1, 'Name is required').optional(),
  depertment: z.string().min(1, 'Department is required').optional(),
}).brand<typeof userModelBrand>();

/** UserModelに関する操作 */
export const UserModel = {
  /** オブジェクトからUserModelを生成する */
  fromObject: (input: UserModelInput): Result<UserModel> => {
    const validation = userModelSchema.safeParse(input);
    if (!validation.success) {
      return Result.err(new Error(`Invalid user data: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },

  create: (input: Omit<UserModelInput, "id">): Result<UserModel> => {
    const userData = { ...input, id: crypto.randomUUID() };
    return UserModel.fromObject(userData);
  },

  /** UserModelのインスタンスを更新する */
  update: (user: UserModel, updates: Partial<Omit<UserModel, "id">>): Result<UserModel> => {
    const updatedUser = { ...user, ...updates, updatedAt: new Date() };
    const validation = userModelSchema.safeParse(updatedUser);

    if (!validation.success) {
      return Result.err(new Error(`Updated user data is invalid: ${validation.error.message}`));
    }

    return Result.ok(validation.data as UserModel);
  }
}

export type ResourceModel = Readonly<z.infer<typeof resourceSchema>>;
export type ResourceModelInput = z.input<typeof resourceSchema>;

declare const resourceBrand: unique symbol;

const resourceSchema = z.object({
  type: z.string().min(1, 'Resource type is required'),
  id: z.string().min(1, 'Resource ID cannot be empty'),
}).brand<typeof resourceBrand>();

export const ResourceModel = {
  create: (input: ResourceModelInput): Result<ResourceModel> => {
    const validation = resourceSchema.safeParse(input);
    if (!validation.success) {
      return Result.err(new Error(`Invalid resource data: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },
}

declare const resourcePermissionBrand: unique symbol;
const resourcePermissionSchema = z.object({
  userId: userIdSchema,
  resource: resourceSchema,
  canRead: z.boolean().optional(),
  canWrite: z.boolean().optional(),
}).brand<typeof resourcePermissionBrand>();
export type ResourcePermissionModel = Readonly<z.infer<typeof resourcePermissionSchema>>
export type ResourcePermissionModelInput = z.input<typeof resourcePermissionSchema>;

export type ResourcePermissionDefaultPolicy = (resource: ResourceModel) => { canRead: boolean, canWrite: boolean };
export const RESOURCE_PERMISSION_DEFAULT_POLICY = createToken('ResourcePermissionDefaultPolicy');

export const ResourcePermissionModel = {
  create: (input: ResourcePermissionModelInput): Result<ResourcePermissionModel> => {
    const validation = resourcePermissionSchema.safeParse(input);
    if (!validation.success) {
      return Result.err(new Error(`Invalid resource permission data: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },

  update: (permission: ResourcePermissionModel | null, updates: Partial<Pick<ResourcePermissionModel, 'canRead' | 'canWrite'>>): Result<ResourcePermissionModel> => {
    const updatedPermission = { ...permission, ...updates };
    const validation = resourcePermissionSchema.safeParse(updatedPermission);

    if (!validation.success) {
      return Result.err(new Error(`Updated resource permission data is invalid: ${validation.error.message}`));
    }

    return Result.ok(validation.data as ResourcePermissionModel);
  },

  canAccess: (
    resource: ResourceModel,
    permission: ResourcePermissionModel | null,
    defaultPermissionPolicy: ResourcePermissionDefaultPolicy): { canRead: boolean; canWrite: boolean } => {
    if (!permission) {
      return defaultPermissionPolicy(resource);
    }
    return {
      canRead: permission.canRead ?? defaultPermissionPolicy(resource).canRead,
      canWrite: permission.canWrite ?? defaultPermissionPolicy(resource).canWrite,
    };
  },
}
