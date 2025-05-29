import { z } from "zod";
import { Result } from "../../shared";

/**
 * ユーザーID値オブジェクト
 */
export type UserId = z.infer<typeof userIdSchema>;

/**
 * UserIDブランド型用のユニークシンボル宣言
 */
declare const userIdBrand: unique symbol;

/**
 * UserIDのスキーマ定義（ブランド型）
 */
const userIdSchema = z.string().min(1, "User ID cannot be empty").brand<typeof userIdBrand>();

/**
 * UserId値オブジェクトに関する操作とユーティリティ
 *
 * UserIdインスタンスの作成と検証のためのファクトリメソッドを提供します。
 */
export const UserId = {
  /**
   * 文字列からバリデーション付きでUserIdを作成
   *
   * @param id - UserIdに変換する文字列
   * @returns 有効なUserIdまたはエラーを含むResult
   */
  fromString: (id: string): Result<UserId> => {
    const validation = userIdSchema.safeParse(id);
    if (!validation.success) {
      return Result.err(new Error(`Invalid User ID: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },
};

/**
 * ユーザーモデル
 *
 * システム内のユーザーエンティティを表す不変のプロパティを持つオブジェクト。
 * ユーザーの識別情報、名前、部署情報を含みます。
 */
export type UserModel = Readonly<z.infer<typeof userModelSchema>>;

/**
 * UserModel作成用の入力型
 *
 * バリデーションとブランド化前の生データを表します。
 * 外部データソースからUserModelインスタンスを作成する際に使用されます。
 */
export type UserModelInput = z.input<typeof userModelSchema>;

/**
 * UserModelブランド型用のユニークシンボル宣言
 *
 * 型システムレベルでUserModelインスタンスを通常のオブジェクトと
 * 区別することを保証します。
 */
declare const userModelBrand: unique symbol;

/**
 * UserModelのスキーマ定義
 *
 * ユーザーデータの構造とバリデーションルールを定義：
 * - id: 必須のUserId（ブランド型文字列）
 * - roles: オプションの文字列配列（デフォルトは["default"]）
 * - name: オプションの文字列（最小長1文字）
 * - depertment: オプションの文字列（最小長1文字）※互換性のためタイポを保持
 */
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
  fromObject: (input: UserModelInput): Result<UserModel> => {
    const validation = userModelSchema.safeParse(input);
    if (!validation.success) {
      return Result.err(new Error(`Invalid user data: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },

  /**
   * 自動生成IDで新しいUserModelを作成
   *
   * @param input - ID以外のユーザーデータ（IDは自動生成される）
   * @returns 生成されたIDを持つ新しいUserModelまたはエラーを含むResult
   */
  create: (input: Omit<UserModelInput, "id">): Result<UserModel> => {
    const userData = { ...input, id: crypto.randomUUID() };
    return UserModel.fromObject(userData);
  },

  /**
   * 既存のUserModelを新しいデータで更新
   *
   * 元のIDを保持しながら更新されたフィールドで新しいUserModelインスタンスを作成します。
   * 変更を追跡するためにupdatedAtタイムスタンプを追加します。
   *
   * @param user - 更新対象の既存UserModel
   * @param updates - 更新するフィールドの部分的なデータ
   * @returns 更新されたUserModelまたはエラーを含むResult
   */
  update: (user: UserModel, updates: Partial<Omit<UserModel, "id">>): Result<UserModel> => {
    const updatedUser = { ...user, ...updates, updatedAt: new Date() };
    const validation = userModelSchema.safeParse(updatedUser);

    if (!validation.success) {
      return Result.err(new Error(`Updated user data is invalid: ${validation.error.message}`));
    }

    return Result.ok(validation.data as UserModel);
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
 *
 * バリデーションとブランド化前のリソースデータを表します。
 */
export type ResourceModelInput = z.input<typeof resourceSchema>;

/**
 * ResourceModelブランド型用のユニークシンボル宣言
 *
 * 型システムレベルでResourceModelインスタンスを通常のオブジェクトと
 * 区別することを保証します。
 */
declare const resourceBrand: unique symbol;

/**
 * リソースのスキーマ定義
 *
 * リソースデータの構造とバリデーションルールを定義：
 * - type: 必須のリソースタイプ文字列（最小長1文字）
 * - id: 必須のリソースID文字列（最小長1文字）
 */
const resourceSchema = z
  .object({
    type: z.string().min(1, "Resource type is required"),
    id: z.string().min(1, "Resource ID cannot be empty"),
  })
  .brand<typeof resourceBrand>();

/**
 * ResourceModelに関する操作とユーティリティ
 *
 * ResourceModelインスタンスの作成とバリデーション機能を提供します。
 */
export const ResourceModel = {
  /**
   * バリデーション付きでResourceModelを作成
   *
   * @param input - リソースデータを含む入力オブジェクト
   * @returns 有効なResourceModelまたはエラーを含むResult
   */
  fromObject: (input: ResourceModelInput): Result<ResourceModel> => {
    const validation = resourceSchema.safeParse(input);
    if (!validation.success) {
      return Result.err(new Error(`Invalid resource data: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },
};

/**
 * ResourcePermissionModelブランド型用のユニークシンボル宣言
 *
 * 型システムレベルでResourcePermissionModelインスタンスを通常のオブジェクトと
 * 区別することを保証します。
 */
declare const resourcePermissionBrand: unique symbol;

/**
 * リソース権限のスキーマ定義
 *
 * リソース権限データの構造とバリデーションルールを定義：
 * - userId: 必須のUserId（権限を持つユーザー）
 * - resource: 必須のResourceModel（権限の対象リソース）
 * - canRead: オプションの読み取り権限フラグ
 * - canWrite: オプションの書き込み権限フラグ
 */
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
 *
 * ユーザーの特定リソースに対する権限を表す不変のオブジェクト。
 * 読み取りと書き込み権限の設定を含みます。
 */
export type ResourcePermissionModel = Readonly<z.infer<typeof resourcePermissionSchema>>;

/**
 * ResourcePermissionModel作成用の入力型
 *
 * バリデーションとブランド化前のリソース権限データを表します。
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
 *
 * リソース権限の作成、更新、アクセス制御判定の機能を提供します。
 */
export const ResourcePermissionModel = {
  /**
   * バリデーション付きでResourcePermissionModelを作成
   *
   * @param input - リソース権限データを含む入力オブジェクト
   * @returns 有効なResourcePermissionModelまたはエラーを含むResult
   */
  create: (input: ResourcePermissionModelInput): Result<ResourcePermissionModel> => {
    const validation = resourcePermissionSchema.safeParse(input);
    if (!validation.success) {
      return Result.err(new Error(`Invalid resource permission data: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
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
  ): Result<ResourcePermissionModel> => {
    const updatedPermission = { ...permission, ...updates };
    const validation = resourcePermissionSchema.safeParse(updatedPermission);

    if (!validation.success) {
      return Result.err(
        new Error(`Updated resource permission data is invalid: ${validation.error.message}`),
      );
    }

    return Result.ok(validation.data as ResourcePermissionModel);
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
