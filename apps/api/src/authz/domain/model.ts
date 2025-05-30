import { z } from "zod";

import { AuthzDomainError } from "./error";

const ErrCodes = AuthzDomainError.codes;

/**
 * ユーザーID値オブジェクト
 */
export type UserId = z.infer<typeof userIdSchema>;

declare const userIdBrand: unique symbol;

const userIdSchema = z.string().min(1, "User ID cannot be empty").brand<typeof userIdBrand>();

/**
 * UserId値オブジェクトに関する操作とユーティリティ
 */
export const UserId = {
  /**
   * 文字列からバリデーション付きでUserIdを作成
   *
   * @param id - UserIdに変換する文字列
   * @returns 有効なUserIdまたはエラーを含むResult
   */
  fromString: (id: string): UserId => {
    const validation = userIdSchema.safeParse(id);
    if (!validation.success) {
      throw new AuthzDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },
};

/**
 * ユーザーモデル
 */
export type UserModel = Readonly<z.infer<typeof userModelSchema>>;

/**
 * UserModel作成用の入力型
 */
export type UserModelInput = z.input<typeof userModelSchema>;

declare const userModelBrand: unique symbol;

const userModelSchema = z
  .object({
    id: userIdSchema,
    roles: z.string().array().optional().default(["default"]), // TODO: Roleもモデルにする
    name: z.string().min(1, "Name is required").optional(),
    depertment: z.string().min(1, "Department is required").optional(),
  })
  .brand<typeof userModelBrand>();

/**
 * UserModelに関する操作とユーティリティ
 *
 * UserModelインスタンスのファクトリメソッド、バリデーション、
 * 操作関数を提供します。
 */
export const UserModel = {
  /**
   * バリデーション付きでプレーンオブジェクトからUserModelを作成
   *
   * @param input - ユーザーデータを含む入力オブジェクト
   * @returns 有効なUserModelまたはエラーを含むResult
   */
  fromObject: (input: UserModelInput): UserModel => {
    const validation = userModelSchema.safeParse(input);
    if (!validation.success) {
      throw new AuthzDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },

  /**
   * 自動生成IDで新しいUserModelを作成
   *
   * @param input - ID以外のユーザーデータ（IDは自動生成される）
   * @returns 生成されたIDを持つ新しいUserModelまたはエラーを含むResult
   */
  create: (input: Omit<UserModelInput, "id">): UserModel => {
    const userData = { ...input, id: crypto.randomUUID() };
    return UserModel.fromObject(userData);
  },
};

/**
 * リソースモデル
 *
 * システム内のリソースエンティティを表す不変のオブジェクト。
 * リソースのタイプと一意識別子を含みます。
 */
export type ResourceModel = Readonly<z.infer<typeof resourceSchema>>;

/**
 * ResourceModel作成用の入力型
 */
export type ResourceModelInput = z.input<typeof resourceSchema>;

declare const resourceBrand: unique symbol;

const resourceSchema = z
  .object({
    type: z.string().min(1, "Resource type is required"),
    id: z.string().min(1, "Resource ID cannot be empty"),
  })
  .brand<typeof resourceBrand>();

/**
 * ResourceModelに関する操作とユーティリティ
 */
export const ResourceModel = {
  /**
   * バリデーション付きでResourceModelを作成
   *
   * @param input - リソースデータを含む入力オブジェクト
   * @returns 有効なResourceModelまたはエラーを含むResult
   */
  fromObject: (input: ResourceModelInput): ResourceModel => {
    const validation = resourceSchema.safeParse(input);
    if (!validation.success) {
      throw new AuthzDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },
};

declare const resourcePermissionBrand: unique symbol;

const resourcePermissionSchema = z
  .object({
    userId: userIdSchema,
    resource: resourceSchema,
    canRead: z.boolean().optional(),
    canWrite: z.boolean().optional(),
  })
  .brand<typeof resourcePermissionBrand>();

/**
 * リソース権限モデル
 */
export type ResourcePermissionModel = Readonly<z.infer<typeof resourcePermissionSchema>>;

/**
 * ResourcePermissionModel作成用の入力型
 */
export type ResourcePermissionModelInput = z.input<typeof resourcePermissionSchema>;

/**
 * リソース権限のデフォルトポリシー関数型
 *
 * 特定のリソースに対するデフォルトの権限設定を決定する関数の型定義。
 * 明示的な権限設定がない場合に使用されます。
 *
 * @param user - 権限を決定する対象のユーザー
 * @param resource - 権限を決定する対象のリソース
 * @returns デフォルトの読み取り・書き込み権限設定
 */
export type ResourcePermissionDefaultPolicy = (
  user: UserModel,
  resource: ResourceModel,
) => {
  canRead: boolean;
  canWrite: boolean;
};

/**
 * ResourcePermissionModelに関する操作とユーティリティ
 */
export const ResourcePermissionModel = {
  /**
   * バリデーション付きでResourcePermissionModelを作成
   *
   * @param input - リソース権限データを含む入力オブジェクト
   * @returns 有効なResourcePermissionModelまたはエラーを含むResult
   */
  fromObject: (input: ResourcePermissionModelInput): ResourcePermissionModel => {
    const validation = resourcePermissionSchema.safeParse(input);
    if (!validation.success) {
      throw new AuthzDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },

  /**
   * 既存のリソース権限を更新
   *
   * 既存の権限設定を新しい値で更新します。nullの場合は新しい権限を作成します。
   *
   * @param permission - 更新対象の既存権限（nullの場合は新規作成）
   * @param updates - 更新する権限フィールドの部分的なデータ
   * @returns 更新されたResourcePermissionModelまたはエラーを含むResult
   */
  update: (
    permission: ResourcePermissionModel | null,
    updates: Partial<Pick<ResourcePermissionModel, "canRead" | "canWrite">>,
  ): ResourcePermissionModel => {
    const updatedPermission = { ...permission, ...updates };
    const validation = resourcePermissionSchema.safeParse(updatedPermission);

    if (!validation.success) {
      throw new AuthzDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }

    return validation.data;
  },

  /**
   * リソースへのアクセス権限を判定
   *
   * 指定されたリソースに対するユーザーのアクセス権限を判定します。
   * 明示的な権限設定がない場合はデフォルトポリシーを適用します。
   *
   * @param resource - アクセス権限を判定する対象のリソース
   * @param permission - ユーザーの権限設定（nullの場合はデフォルトポリシーを使用）
   * @param defaultPermissionPolicy - デフォルト権限ポリシー関数
   * @returns 読み取り・書き込み権限の判定結果
   */
  canAccess: (
    user: UserModel,
    resource: ResourceModel,
    permission: ResourcePermissionModel | null,
    defaultPermissionPolicy: ResourcePermissionDefaultPolicy,
  ): { canRead: boolean; canWrite: boolean } => {
    if (!permission) {
      return defaultPermissionPolicy(user, resource);
    }
    return {
      canRead: permission.canRead ?? defaultPermissionPolicy(user, resource).canRead,
      canWrite: permission.canWrite ?? defaultPermissionPolicy(user, resource).canWrite,
    };
  },
};
