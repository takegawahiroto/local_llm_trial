# オニオンアーキテクチャ開発規約

## 1. アーキテクチャ概要

### 1.1 基本原則

本アーキテクチャは、オニオンアーキテクチャをベースとし、以下の原則に従います：

- **依存性逆転の原則**: 外側のレイヤーは内側のレイヤーに依存するが、その逆は禁止
- **関心の分離**: 各レイヤーは明確な責務を持つ
- **テスタビリティ**: 各レイヤーは独立してテスト可能
- **型安全性**: TypeScriptの型システムを最大限活用

### 1.2 レイヤー構成

```
src/
├── shared/           # 共通ユーティリティ
│   ├── di.ts        # DIコンテナ
│   ├── result.ts    # Result型
│   └── transaction/ # トランザクション管理
├── [context]/       # ビジネスコンテキスト（例: authz, order, payment）
│   ├── domain/      # ドメイン層
│   ├── usecase/     # ユースケース層
│   ├── infra/       # インフラストラクチャ層
│   └── module.ts    # モジュール定義
└── main/            # アプリケーションエントリーポイント
    └── handler/     # HTTPハンドラー層
```

## 2. 各レイヤーの責務と実装規約

### 2.1 ドメイン層 (`domain/`)

#### 責務
- ビジネスルールとドメインモデルの定義
- ビジネス不変条件の保証
- ドメイン固有の振る舞いの実装

#### 実装規約

**モデル定義** (`model.ts`)
```typescript
// 値オブジェクトの定義
export type UserId = z.infer<typeof userIdSchema>;
const userIdSchema = z.string().min(1).brand<typeof userIdBrand>();

export const UserId = {
  fromString: (id: string): Result<UserId> => {
    const validation = userIdSchema.safeParse(id);
    if (!validation.success) {
      return Result.err(new Error(`Invalid User ID: ${validation.error.message}`));
    }
    return Result.ok(validation.data);
  },
};

// エンティティの定義
export type UserModel = Readonly<z.infer<typeof userModelSchema>>;
const userModelSchema = z.object({
  id: userIdSchema,
  name: z.string().optional(),
  // ...
}).brand<typeof userModelBrand>();

export const UserModel = {
  fromObject: (input: UserModelInput): Result<UserModel> => {
    // バリデーションとインスタンス生成
  },
  create: (input: Omit<UserModelInput, "id">): Result<UserModel> => {
    // ID自動生成を含む新規作成
  },
  update: (user: UserModel, updates: Partial<...>): Result<UserModel> => {
    // 不変性を保ちながら更新
  },
};
```

**リポジトリインターフェース** (`repository.ts`)
```typescript
export type UserRepositoryError = { 
  type: "InternalError"; 
  message: string 
};

export interface UserRepository {
  listUsers: (tx: Tx) => Promise<Result<UserId[], UserRepositoryError>>;
  getUserById: (tx: Tx, userId: UserId) => Promise<Result<UserModel | null, UserRepositoryError>>;
  saveUser: (tx: Tx, user: UserModel) => Promise<Result<UserModel, UserRepositoryError>>;
  deleteUser: (tx: Tx, userId: UserId) => Promise<Result<void, UserRepositoryError>>;
}
```

#### ドメイン層のルール
- 外部ライブラリへの依存は最小限に（zodなどバリデーション用途は可）
- インフラ層の詳細（DB、API等）への依存禁止
- すべての公開関数は`Result`型を返す
- モデルは不変（Readonly）として定義
- ブランド型を活用して型安全性を高める

### 2.2 ユースケース層 (`usecase/`)

#### 責務
- アプリケーションのビジネスロジックの実装
- トランザクション境界の管理
- 複数のドメインモデル/リポジトリの調整

#### 実装規約

```typescript
export type AuthzUserCaseError =
  | { type: "InvalidInput"; message: string }
  | { type: "RepositoryError"; message: string };

export interface AuthorizationUseCase {
  listUsers: () => Promise<Result<UserId[], AuthzUserCaseError>>;
  getUser: (userId: UserId) => Promise<Result<UserProfile | null, AuthzUserCaseError>>;
  // 外部公開用の型に変換して返す
}

export class AuthorizationUseCaseImpl implements AuthorizationUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly userRepo: UserRepository,
    private readonly permissionRepo: PermissionRepository,
    private readonly defaultPermissionPolicy: ResourcePermissionDefaultPolicy,
  ) {}

  async listUsers(): Promise<Result<UserId[], AuthzUserCaseError>> {
    return this.transactionManager.executeInTx(async (tx) => {
      const users = await this.userRepo.listUsers(tx);
      if (!users.success) {
        return Result.err({
          type: "RepositoryError",
          message: users.error.message,
        });
      }
      return Result.ok(users.value);
    });
  }
}
```

#### ユースケース層のルール
- 必ずインターフェースを定義し、実装と分離
- トランザクションは`TransactionManager`を使用
- ドメインモデルの生成・検証はドメイン層に委譲
- エラーは適切な型に変換して返す
- 外部に公開する型はドメインモデルそのものではなく、必要に応じて変換

### 2.3 インフラストラクチャ層 (`infra/`)

#### 責務
- 外部システムとの接続実装
- リポジトリインターフェースの実装
- 技術固有の詳細の隠蔽

#### 実装規約

```typescript
export class DrizzleUserRepository implements UserRepository {
  constructor(
    private readonly txContainer: TransactionAdapter<DrizzlePgTransaction>
  ) {}

  async listUsers(tx: Tx): Promise<Result<UserId[], UserRepositoryError>> {
    try {
      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;

      const result = await transaction.select({ id: users.id }).from(users);
      
      // ドメインモデルへの変換
      const userIds: UserId[] = [];
      for (const row of result) {
        const userIdResult = UserId.fromString(row.id);
        if (!userIdResult.success) {
          return Result.err({
            type: "InternalError",
            message: `Invalid user ID in database: ${userIdResult.error.message}`,
          });
        }
        userIds.push(userIdResult.value);
      }

      return Result.ok(userIds);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to list users: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
}
```

#### インフラ層のルール
- リポジトリインターフェースを忠実に実装
- 例外は`Result`型でラップして返す
- データベースのスキーマ定義は`schema.ts`に集約
- 外部ライブラリ固有の型はこの層に閉じ込める
- トランザクションは`TransactionAdapter`を通じて扱う

### 2.4 モジュール定義 (`module.ts`)

#### 責務
- コンテキストの公開インターフェース定義
- DI設定の定義
- 実装の選択肢の提供
- 外部依存の明示

#### 実装規約

```typescript
/**
 * [コンテキスト名]モジュール
 * 
 * このモジュールは[コンテキストの責務]を担当します。
 * 
 * @module
 */

// ========================================
// 1. 内部インポート（ドメイン層から順に）
// ========================================
import type { UserModel, ResourceModel } from "./domain/model";
import { UserId } from "./domain/model";
import type { UserRepository, PermissionRepository } from "./domain/repository";
import { type AuthorizationUseCase, AuthorizationUseCaseImpl } from "./usecase";
import { DrizzleUserRepository } from "./infra/drizzle-pg/user-repository";
import { DrizzlePermissionRepository } from "./infra/drizzle-pg/permission-repository";

// ========================================
// 2. 外部依存のインポート
// ========================================
import { defineDependency, defineImpl } from "../shared";
import { drizzlePgTransactionManager } from "../shared/transaction/drizzle-pg";

// ========================================
// 3. 公開型のエクスポート
// ========================================
// 外部に公開する型（他のコンテキストが使用する最小限の型のみ）
export type { 
  Resource, 
  UserProfile, 
  AuthorizationUseCase as UseCase  // エイリアスで簡潔な名前を提供
} from "./usecase";

// 値オブジェクトなど、他コンテキストで必要な具象型
export { UserId } from "./domain/model";

// ========================================
// 4. プラグイン定義（カスタマイズポイント）
// ========================================
/**
 * 認可コンテキストのプラグイン設定
 * 
 * @description
 * アプリケーション固有の振る舞いをカスタマイズするための設定
 */
export type Plugins = {
  /** デフォルトの権限ポリシー関数 */
  permissionDefaultPolicy: ResourcePermissionDefaultPolicy;
  
  /** ログ設定（オプション） */
  logger?: Logger;
  
  /** メトリクス収集（オプション） */
  metrics?: MetricsCollector;
};

export const plugins = defineDependency<Plugins>("Authz.Plugins");

// ========================================
// 5. 内部依存の定義（外部に公開しない）
// ========================================
const userRepositoryToken = defineDependency<UserRepository>("Authz.UserRepository");
const permissionRepositoryToken = defineDependency<PermissionRepository>("Authz.PermissionRepository");

// ========================================
// 6. ユースケースの定義と実装
// ========================================
const useCaseToken = defineDependency<AuthorizationUseCase>("Authz.UseCase");

/**
 * 認可ユースケースの実装選択肢
 * 
 * @description
 * 異なるインフラストラクチャに対応した実装を提供
 */
export const useCase = {
  /** DIトークン（テスト時のモック注入用） */
  token: useCaseToken,
  
  /**
   * Drizzle PostgreSQL実装
   * 
   * @requires drizzlePgTransactionManager
   * @requires plugins
   */
  drizzlePg: defineImpl(useCaseToken, {
    dependencies: {
      plugins,
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
    },
    factory: ({ plugins, drizzlePgTransactionManager }) => {
      return new AuthorizationUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleUserRepository(drizzlePgTransactionManager.txAdapter),
        new DrizzlePermissionRepository(drizzlePgTransactionManager.txAdapter),
        plugins.permissionDefaultPolicy,
      );
    },
  }),
  
  /**
   * インメモリ実装（テスト用）
   * 
   * @requires plugins
   */
  inMemory: defineImpl(useCaseToken, {
    dependencies: { plugins },
    factory: ({ plugins }) => {
      // インメモリ実装
      return new AuthorizationUseCaseImpl(
        new InMemoryTransactionManager(),
        new InMemoryUserRepository(),
        new InMemoryPermissionRepository(),
        plugins.permissionDefaultPolicy,
      );
    },
  }),
};

// ========================================
// 7. ヘルパー関数・ユーティリティ（オプション）
// ========================================
/**
 * モジュールの依存関係をすべて登録するヘルパー
 * 
 * @param container - DIコンテナインスタンス
 * @param options - 登録オプション
 */
export function registerAuthzModule(
  container: DIContainer,
  options: {
    implementation: 'drizzlePg' | 'inMemory';
    plugins: Plugins;
  }
): void {
  container.registerValue(plugins, options.plugins);
  container.registerImpl(useCase[options.implementation]);
}

// ========================================
// 8. 型ガード・アサーション（必要に応じて）
// ========================================
export const guards = {
  isUserId: (value: unknown): value is UserId => {
    return typeof value === 'string' && value.length > 0;
  },
};
```

#### モジュール定義の詳細ルール

##### 1. ファイル構成
- 必ず`module.ts`という名前にする
- コンテキストのルートディレクトリに配置
- JSDocコメントでモジュールの目的を明記

##### 2. インポート順序
1. 内部インポート（ドメイン→ユースケース→インフラの順）
2. 外部依存（shared、他コンテキスト）
3. サードパーティライブラリ（使用する場合）

##### 3. エクスポート規則
- **必須エクスポート**：
  - ユースケースインターフェース（`UseCase`としてエイリアス）
  - プラグイン型（`Plugins`）
  - プラグイントークン（`plugins`）
  - ユースケース実装オブジェクト（`useCase`）

- **選択的エクスポート**：
  - 他コンテキストで必要な値オブジェクト
  - 共有される型定義
  - ヘルパー関数

- **エクスポート禁止**：
  - ドメインモデルの実装詳細
  - リポジトリインターフェース/実装
  - インフラ層の具象クラス

##### 4. プラグイン設計
```typescript
export type Plugins = {
  // 必須プラグイン：コンテキスト固有の振る舞い
  requiredPlugin: PluginType;
  
  // オプションプラグイン：横断的関心事
  logger?: Logger;
  metrics?: MetricsCollector;
  cache?: CacheProvider;
  
  // 設定オブジェクト
  config?: {
    timeout?: number;
    retryCount?: number;
  };
};
```

##### 5. 実装選択肢の命名
- データベース実装：`drizzlePg`, `mongoDb`, `dynamoDb`
- テスト実装：`inMemory`, `mock`
- 特殊実装：`cached`, `distributed`

##### 6. 依存関係の明示
```typescript
/**
 * 外部依存関係の一覧
 * 
 * このモジュールは以下の外部依存を必要とします：
 * - drizzlePgTransactionManager: トランザクション管理
 * - logger (optional): ロギング
 */
```

##### 7. バージョニング（将来の拡張性）
```typescript
// 将来的なバージョニング対応
export const moduleInfo = {
  name: 'authz',
  version: '1.0.0',
  compatibleWith: {
    shared: '^1.0.0',
  },
};
```

#### モジュール定義のアンチパターン

##### ❌ 避けるべきパターン
```typescript
// Bad: 実装クラスの直接エクスポート
export { AuthorizationUseCaseImpl };

// Bad: リポジトリの公開
export { UserRepository };

// Bad: インフラ詳細の露出
export { drizzleSchema };

// Bad: 内部トークンの公開
export { userRepositoryToken };
```

##### ✅ 推奨パターン
```typescript
// Good: インターフェースのみ公開
export type { AuthorizationUseCase as UseCase };

// Good: 実装選択肢をオブジェクトでグループ化
export const useCase = {
  token: useCaseToken,
  drizzlePg: ...,
  inMemory: ...,
};

// Good: プラグインによる拡張性
export type Plugins = { ... };
export const plugins = defineDependency<Plugins>(...);
```

## 3. 共通コンポーネント (`shared/`)

### 3.1 DIコンテナ

```typescript
// トークンの定義
export const database = defineDependency<Database>("Database");

// 実装の定義
export const databaseImpl = defineImpl(database, {
  dependencies: { config },
  factory: ({ config }) => new DatabaseImpl(config),
});

// 登録と解決
const container = new DIContainer();
container.registerImpl(databaseImpl);
const db = container.resolve(database);
```

### 3.2 Result型

```typescript
// 使用例
function divide(a: number, b: number): Result<number, string> {
  if (b === 0) {
    return Result.err("Division by zero");
  }
  return Result.ok(a / b);
}

// チェーン処理
const result = divide(10, 2);
const doubled = Result.map(result, x => x * 2);
```

### 3.3 トランザクション管理

```typescript
// TransactionManagerの使用
return this.transactionManager.executeInTx(async (tx) => {
  // トランザクション内での処理
  const user = await this.userRepo.saveUser(tx, userData);
  const permission = await this.permissionRepo.savePermission(tx, permData);
  return Result.ok({ user, permission });
});
```

## 4. アプリケーション構成

### 4.1 ハンドラー層の配置

#### オプション1: モジュール外配置（推奨）
```
src/
├── authz/
│   └── module.ts
├── order/
│   └── module.ts
└── main/
    └── handler/
        ├── authz/
        │   └── routes.ts
        └── order/
            └── routes.ts
```

**メリット**
- モジュールの独立性が高い
- ハンドラー層の技術（REST/GraphQL）変更が容易
- 複数アプリケーションでのモジュール再利用が容易

#### オプション2: モジュール内配置
```
src/
├── authz/
│   ├── handler/
│   │   └── routes.ts
│   └── module.ts
└── order/
    ├── handler/
    │   └── routes.ts
    └── module.ts
```

**メリット**
- コンテキストごとに完結
- 関連コードが近い

### 4.2 エントリーポイント

```typescript
// main.ts
async function main() {
  // DI設定
  const container = new DIContainer();
  
  // 共通依存の登録
  container.registerValue(drizzlePgDatabase, db);
  container.registerImpl(drizzlePgTransactionManager);
  
  // コンテキスト固有の設定
  container.registerValue(Authz.plugins, {
    permissionDefaultPolicy: defaultPolicy,
  });
  container.registerImpl(Authz.useCase.drizzlePg);
  
  // ハンドラーの初期化
  const app = new Hono();
  setupAuthzRoutes(app, container);
  
  return app;
}
```

## 5. テスト戦略

### 5.1 テストの配置

```
src/
└── [context]/
    ├── domain/
    │   ├── model.ts
    │   └── model.test.ts      # ドメインモデルのユニットテスト
    ├── usecase/
    │   ├── index.ts
    │   └── index.test.ts      # ユースケースのテスト（必須）
    ├── infra/
    │   └── repository.test.ts  # 統合テスト（オプション）
    └── module.test.ts          # モジュール統合テスト
```

### 5.2 テストの方針

#### 優先度
1. **必須**: ユースケーステスト（ビジネスロジックの保証）
2. **推奨**: 複雑なドメインモデルのテスト
3. **選択的**: インフラ層の統合テスト
4. **選択的**: E2Eテスト（ハンドラー経由）

#### ユースケーステスト（必須）
```typescript
// [context]/usecase/index.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { DIContainer } from '../../shared';
import { TestHelpers } from '../../shared/test';
import * as Authz from '../module';

describe("AuthorizationUseCase", () => {
  let container: DIContainer;
  let useCase: Authz.UseCase;
  
  beforeEach(async () => {
    container = new DIContainer();
    
    // テスト用の設定
    container.registerValue(Authz.plugins, {
      permissionDefaultPolicy: (user, resource) => ({
        canRead: true,
        canWrite: false,
      }),
    });
    
    // インメモリ実装を使用
    container.registerImpl(Authz.useCase.inMemory);
    
    useCase = container.resolve(Authz.useCase);
  });
  
  describe("createUser", () => {
    it("should create a user with valid data", async () => {
      // Arrange
      const userData = {
        name: "Test User",
        department: "Engineering",
      };
      
      // Act
      const result = await useCase.createUser(userData);
      
      // Assert
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.value).toBeDefined();
        
        // 作成されたユーザーの確認
        const user = await useCase.getUser(result.value);
        expect(user.success).toBe(true);
        if (user.success && user.value) {
          expect(user.value.name).toBe(userData.name);
          expect(user.value.department).toBe(userData.department);
        }
      }
    });
    
    it("should fail with invalid data", async () => {
      // Arrange
      const invalidData = {
        name: "", // 無効な名前
        department: "Engineering",
      };
      
      // Act
      const result = await useCase.createUser(invalidData);
      
      // Assert
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.type).toBe("InvalidInput");
      }
    });
  });
  
  describe("canAccess", () => {
    it("should apply default policy for resources without explicit permissions", async () => {
      // Arrange
      const user = await TestHelpers.createTestUser(useCase);
      const resources = {
        doc1: { type: "document", id: "doc-1" },
        admin1: { type: "admin", id: "admin-1" },
      };
      
      // Act
      const result = await useCase.canAccess(user.id, resources);
      
      // Assert
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.value.doc1.canRead).toBe(true);
        expect(result.value.doc1.canWrite).toBe(false);
        expect(result.value.admin1.canRead).toBe(true);
        expect(result.value.admin1.canWrite).toBe(false);
      }
    });
  });
});
```

#### ドメインモデルテスト（複雑なロジックがある場合）
```typescript
// [context]/domain/model.test.ts
import { describe, it, expect } from 'vitest';
import { UserModel, UserId } from './model';

describe("UserModel", () => {
  describe("fromObject", () => {
    it("should create a valid user model", () => {
      const result = UserModel.fromObject({
        id: "123",
        name: "John Doe",
        department: "Engineering",
        roles: ["developer"],
      });
      
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.value.name).toBe("John Doe");
      }
    });
    
    it("should fail with invalid data", () => {
      const result = UserModel.fromObject({
        id: "", // 無効なID
        name: "John Doe",
      });
      
      expect(result.success).toBe(false);
    });
  });
  
  describe("update", () => {
    it("should update user preserving immutability", () => {
      const original = UserModel.create({
        name: "John",
        department: "Engineering",
      });
      
      if (original.success) {
        const updated = UserModel.update(original.value, {
          department: "Management",
        });
        
        expect(updated.success).toBe(true);
        if (updated.success) {
          // 新しいインスタンスが作成されている
          expect(updated.value).not.toBe(original.value);
          expect(updated.value.department).toBe("Management");
          expect(original.value.department).toBe("Engineering");
        }
      }
    });
  });
});

describe("UserId", () => {
  it("should validate non-empty strings", () => {
    const valid = UserId.fromString("user-123");
    expect(valid.success).toBe(true);
    
    const invalid = UserId.fromString("");
    expect(invalid.success).toBe(false);
  });
});
```

#### モジュール統合テスト
```typescript
// [context]/module.test.ts
import { describe, it, expect } from 'vitest';
import { DIContainer } from '../shared';
import * as Authz from './module';

describe("Authz Module Integration", () => {
  it("should properly export all required components", () => {
    // 必須エクスポートの確認
    expect(Authz.useCase).toBeDefined();
    expect(Authz.plugins).toBeDefined();
    expect(Authz.UserId).toBeDefined();
  });
  
  it("should register and resolve with drizzlePg implementation", () => {
    const container = new DIContainer();
    
    // 必要な依存関係を登録
    container.registerValue(drizzlePgDatabase, mockDb);
    container.registerImpl(drizzlePgTransactionManager);
    container.registerValue(Authz.plugins, mockPlugins);
    container.registerImpl(Authz.useCase.drizzlePg);
    
    // 解決できることを確認
    const useCase = container.resolve(Authz.useCase);
    expect(useCase).toBeDefined();
  });
  
  it("should support helper registration", () => {
    const container = new DIContainer();
    
    // ヘルパー関数を使用
    Authz.registerAuthzModule(container, {
      implementation: 'inMemory',
      plugins: mockPlugins,
    });
    
    const useCase = container.resolve(Authz.useCase);
    expect(useCase).toBeDefined();
  });
});
```

### 5.3 テストユーティリティ

#### 共通テストヘルパー
```typescript
// shared/test/helpers.ts
export const TestHelpers = {
  // Result型のアサーション
  expectSuccess<T>(result: Result<T, any>): asserts result is { success: true; value: T } {
    expect(result.success).toBe(true);
  },
  
  expectError<E>(result: Result<any, E>): asserts result is { success: false; error: E } {
    expect(result.success).toBe(false);
  },
  
  // 値の取得（テスト用）
  unwrap<T>(result: Result<T, any>): T {
    TestHelpers.expectSuccess(result);
    return result.value;
  },
  
  // テストデータビルダー
  createTestUser: async (useCase: Authz.UseCase): Promise<{ id: Authz.UserId }> => {
    const result = await useCase.createUser({
      name: "Test User",
      department: "Test",
    });
    TestHelpers.expectSuccess(result);
    return { id: result.value };
  },
};

// モックビルダー
export class MockBuilder {
  static repository<T>(): jest.Mocked<T> {
    return new Proxy({} as jest.Mocked<T>, {
      get: (target, prop) => {
        if (!target[prop]) {
          target[prop] = jest.fn().mockResolvedValue(Result.ok(null));
        }
        return target[prop];
      },
    });
  }
}
```

#### コンテキスト固有のテストユーティリティ
```typescript
// [context]/test/fixtures.ts
export const fixtures = {
  validUser: (): UserModelInput => ({
    id: "test-user-1",
    name: "Test User",
    department: "Engineering",
    roles: ["developer"],
  }),
  
  validResource: (): Resource => ({
    type: "document",
    id: "doc-1",
  }),
  
  defaultPermissionPolicy: (): ResourcePermissionDefaultPolicy => 
    (user, resource) => ({
      canRead: true,
      canWrite: user.roles.includes("admin"),
    }),
};

// [context]/test/builders.ts
export class UserBuilder {
  private data: Partial<UserModelInput> = {};
  
  withName(name: string): this {
    this.data.name = name;
    return this;
  }
  
  withRoles(...roles: string[]): this {
    this.data.roles = roles;
    return this;
  }
  
  build(): Result<UserModel> {
    return UserModel.fromObject({
      id: this.data.id || "test-id",
      name: this.data.name || "Test User",
      department: this.data.department || "Test Dept",
      roles: this.data.roles || ["default"],
    });
  }
}
```

### 5.4 テストのベストプラクティス

#### 1. Arrange-Act-Assert パターン
```typescript
it("should do something", async () => {
  // Arrange: テストデータと前提条件の準備
  const user = new UserBuilder().withRoles("admin").build();
  
  // Act: テスト対象の実行
  const result = await useCase.updateUser(user);
  
  // Assert: 結果の検証
  expect(result.success).toBe(true);
});
```

#### 2. テストケースの命名
- `should [期待される結果] when [条件]`
- 日本語での記述も可：`"ユーザーが作成できる"`

#### 3. エラーケースの網羅
```typescript
describe("error cases", () => {
  it.each([
    { name: "", error: "InvalidInput" },
    { name: null, error: "InvalidInput" },
    { name: "a".repeat(256), error: "InvalidInput" },
  ])("should fail with $error when name is $name", async ({ name, error }) => {
    const result = await useCase.createUser({ name });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.type).toBe(error);
    }
  });
});
```

#### 4. モックの適切な使用
```typescript
// ❌ Bad: 実装の詳細をモック
const mockRepo = {
  getUserById: jest.fn().mockImplementation((id) => {
    // 複雑な実装...
  }),
};

// ✅ Good: 振る舞いのみをモック
const mockRepo = MockBuilder.repository<UserRepository>();
mockRepo.getUserById.mockResolvedValue(Result.ok(testUser));
```

### 5.5 継続的インテグレーション

#### テストの実行設定
```json
// package.json
{
  "scripts": {
    "test": "vitest",
    "test:unit": "vitest --run --testPathPattern='.test.ts

## 6. コンテキスト間連携

### 6.1 基本方針

- コンテキスト間は疎結合を保つ
- 他コンテキストへはUseCaseインターフェースを通じてアクセス
- 共有が必要な値オブジェクトは`shared/`に配置を検討
- 循環依存の禁止

### 6.2 依存関係の定義

#### 依存グラフの管理
```typescript
/**
 * コンテキスト間の依存関係を明示的に定義
 * 
 * 依存の方向：
 * main → order → authz
 *      ↘        ↗
 *        payment
 */
```

#### 依存関係の宣言
```typescript
// order/module.ts
export type ExternalDependencies = {
  authzUseCase: Authz.UseCase;
  paymentUseCase: Payment.UseCase;
};

export const externalDeps = {
  authz: defineDependency<Authz.UseCase>("Order.External.Authz"),
  payment: defineDependency<Payment.UseCase>("Order.External.Payment"),
};
```

### 6.3 実装例

#### 依存する側のコンテキスト
```typescript
// order/usecase/index.ts
export class OrderUseCaseImpl implements OrderUseCase {
  constructor(
    private readonly authzUseCase: Authz.UseCase,
    private readonly paymentUseCase: Payment.UseCase,
    // 内部依存...
  ) {}
  
  async createOrder(
    userId: Authz.UserId,  // 他コンテキストの型を使用
    items: OrderItem[]
  ): Promise<Result<OrderId, OrderError>> {
    // 認可チェック
    const canAccess = await this.authzUseCase.canAccess(userId, {
      order: { type: "order", id: "new" },
    });
    
    if (!canAccess.success || !canAccess.value.order.canWrite) {
      return Result.err({ type: "PermissionDenied" });
    }
    
    // 注文作成処理...
    
    // 支払い処理
    const payment = await this.paymentUseCase.processPayment({
      userId,
      amount: totalAmount,
      orderId: order.id,
    });
    
    if (!payment.success) {
      // ロールバック処理
      return Result.err({ type: "PaymentFailed" });
    }
    
    return Result.ok(order.id);
  }
}
```

#### モジュール定義での依存注入
```typescript
// order/module.ts
export const useCase = {
  token: useCaseToken,
  
  standard: defineImpl(useCaseToken, {
    dependencies: {
      // 外部依存
      authzUseCase: externalDeps.authz,
      paymentUseCase: externalDeps.payment,
      // 内部依存
      transactionManager: drizzlePgTransactionManager.token,
      orderRepository: orderRepositoryToken,
    },
    factory: (deps) => {
      return new OrderUseCaseImpl(
        deps.authzUseCase,
        deps.paymentUseCase,
        deps.transactionManager,
        new DrizzleOrderRepository(deps.transactionManager.txAdapter),
      );
    },
  }),
};
```

### 6.4 共有型の管理

#### shared/に配置すべき型
```typescript
// shared/domain/value-objects.ts
export type Money = z.infer<typeof moneySchema>;
const moneySchema = z.object({
  amount: z.number().positive(),
  currency: z.enum(['USD', 'EUR', 'JPY']),
});

export const Money = {
  fromAmount: (amount: number, currency: string): Result<Money> => {
    return validateAndCreate(moneySchema, { amount, currency });
  },
};

// shared/domain/types.ts
export type EntityId<T> = string & { readonly _brand: T };
export type UserId = EntityId<'User'>;
export type OrderId = EntityId<'Order'>;
```

#### コンテキスト固有の型は公開しない
```typescript
// ❌ Bad: ドメインモデルを他コンテキストに公開
export type { UserModel } from "./domain/model";

// ✅ Good: 必要最小限の情報のみ公開
export type UserProfile = {
  id: UserId;
  name?: string;
  department?: string;
};
```

### 6.5 イベント駆動による疎結合化

#### イベントの定義
```typescript
// shared/events/types.ts
export interface DomainEvent<T = unknown> {
  id: string;
  type: string;
  occurredAt: Date;
  payload: T;
}

// order/domain/events.ts
export type OrderCreatedEvent = DomainEvent<{
  orderId: OrderId;
  userId: UserId;
  totalAmount: Money;
}>;
```

#### イベントバスの活用
```typescript
// shared/events/bus.ts
export interface EventBus {
  publish<T extends DomainEvent>(event: T): Promise<void>;
  subscribe<T extends DomainEvent>(
    eventType: string,
    handler: (event: T) => Promise<void>
  ): void;
}

// コンテキスト間の非同期連携
orderUseCase.on('OrderCreated', async (event) => {
  await notificationUseCase.sendOrderConfirmation(event.payload);
});
```

### 6.6 アンチパターンと対策

#### ❌ 循環依存
```typescript
// Bad: A → B → A の循環依存
// authz/usecase が order/usecase に依存
// order/usecase が authz/usecase に依存
```

**対策**：
- イベント駆動アーキテクチャの採用
- 共通インターフェースの抽出
- 依存の方向を一方向に整理

#### ❌ 過度な結合
```typescript
// Bad: 他コンテキストの内部実装に依存
import { UserRepository } from "../authz/domain/repository";
```

**対策**：
- UseCaseインターフェースのみを使用
- 必要な操作をUseCaseに追加

#### ❌ データの重複管理
```typescript
// Bad: 各コンテキストでUserデータを保持
// order context: { userId, userName, userEmail }
// payment context: { userId, userName, userAddress }
```

**対策**：
- 各コンテキストは必要最小限の情報のみ保持
- マスターデータは単一のコンテキストで管理
- 必要に応じて問い合わせ

## 7. エラーハンドリング

### 7.1 基本方針

- 例外は使わず`Result`型で表現
- エラーは適切な粒度で型定義
- ユーザー向けメッセージとログ用詳細を分離

### 7.2 エラー型の設計

```typescript
// レイヤーごとのエラー定義
export type DomainError =
  | { type: "ValidationError"; field: string; message: string }
  | { type: "BusinessRuleViolation"; rule: string; message: string };

export type UseCaseError =
  | { type: "InvalidInput"; message: string }
  | { type: "NotFound"; resource: string; id: string }
  | { type: "PermissionDenied"; message: string }
  | { type: "InternalError"; message: string };
```

## 8. 命名規則

### 8.1 ファイル名

- ケバブケース: `user-repository.ts`
- テストファイル: `[name].test.ts`
- 型定義専用: `types.ts`

### 8.2 クラス・インターフェース

- インターフェース: `UserRepository`
- 実装クラス: `DrizzleUserRepository`
- ユースケース: `AuthorizationUseCase` / `AuthorizationUseCaseImpl`

### 8.3 関数・メソッド

- キャメルケース: `getUserById`
- ファクトリ: `fromObject`, `create`
- 検証: `validate`, `canAccess`

## 9. ベストプラクティス

### 9.1 不変性の維持

```typescript
// Good
export type UserModel = Readonly<{
  id: UserId;
  name: string;
}>;

// Bad
export type UserModel = {
  id: UserId;
  name: string;
};
```

### 9.2 早期リターン

```typescript
// Good
async function getUser(id: string): Promise<Result<User, Error>> {
  const userId = UserId.fromString(id);
  if (!userId.success) {
    return Result.err(userId.error);
  }
  
  const user = await repo.findById(userId.value);
  if (!user.success) {
    return Result.err(user.error);
  }
  
  return Result.ok(user.value);
}
```

### 9.3 明示的な型定義

```typescript
// Good
export interface AuthorizationUseCase {
  listUsers: () => Promise<Result<UserId[], AuthzUserCaseError>>;
}

// Bad
export interface AuthorizationUseCase {
  listUsers: () => Promise<any>;
}
```

## 10. 禁止事項

1. **レイヤー違反**: 内側のレイヤーが外側のレイヤーに依存すること
2. **直接的な例外スロー**: `Result`型を使わずに例外を投げること
3. **any型の使用**: 必ず適切な型を定義すること
4. **ドメインモデルの直接公開**: 外部APIにドメインモデルをそのまま露出すること
5. **グローバル状態**: シングルトンやグローバル変数の使用

## 付録: チェックリスト

新しいコンテキストを追加する際のチェックリスト：

- [ ] ドメインモデルの定義
- [ ] リポジトリインターフェースの定義
- [ ] ユースケースインターフェースの定義
- [ ] インフラ層の実装
- [ ] module.tsでの公開設定
- [ ] ユースケーステストの作成
- [ ] DIコンテナへの登録
- [ ] ハンドラーの実装（必要に応じて）",
    "test:integration": "vitest --run --testPathPattern='.integration.test.ts

## 6. コンテキスト間連携

### 6.1 基本方針

- コンテキスト間は疎結合を保つ
- 他コンテキストへはUseCaseインターフェースを通じてアクセス
- 共有が必要な値オブジェクトは`shared/`に配置を検討
- 循環依存の禁止

### 6.2 依存関係の定義

#### 依存グラフの管理
```typescript
/**
 * コンテキスト間の依存関係を明示的に定義
 * 
 * 依存の方向：
 * main → order → authz
 *      ↘        ↗
 *        payment
 */
```

#### 依存関係の宣言
```typescript
// order/module.ts
export type ExternalDependencies = {
  authzUseCase: Authz.UseCase;
  paymentUseCase: Payment.UseCase;
};

export const externalDeps = {
  authz: defineDependency<Authz.UseCase>("Order.External.Authz"),
  payment: defineDependency<Payment.UseCase>("Order.External.Payment"),
};
```

### 6.3 実装例

#### 依存する側のコンテキスト
```typescript
// order/usecase/index.ts
export class OrderUseCaseImpl implements OrderUseCase {
  constructor(
    private readonly authzUseCase: Authz.UseCase,
    private readonly paymentUseCase: Payment.UseCase,
    // 内部依存...
  ) {}
  
  async createOrder(
    userId: Authz.UserId,  // 他コンテキストの型を使用
    items: OrderItem[]
  ): Promise<Result<OrderId, OrderError>> {
    // 認可チェック
    const canAccess = await this.authzUseCase.canAccess(userId, {
      order: { type: "order", id: "new" },
    });
    
    if (!canAccess.success || !canAccess.value.order.canWrite) {
      return Result.err({ type: "PermissionDenied" });
    }
    
    // 注文作成処理...
    
    // 支払い処理
    const payment = await this.paymentUseCase.processPayment({
      userId,
      amount: totalAmount,
      orderId: order.id,
    });
    
    if (!payment.success) {
      // ロールバック処理
      return Result.err({ type: "PaymentFailed" });
    }
    
    return Result.ok(order.id);
  }
}
```

#### モジュール定義での依存注入
```typescript
// order/module.ts
export const useCase = {
  token: useCaseToken,
  
  standard: defineImpl(useCaseToken, {
    dependencies: {
      // 外部依存
      authzUseCase: externalDeps.authz,
      paymentUseCase: externalDeps.payment,
      // 内部依存
      transactionManager: drizzlePgTransactionManager.token,
      orderRepository: orderRepositoryToken,
    },
    factory: (deps) => {
      return new OrderUseCaseImpl(
        deps.authzUseCase,
        deps.paymentUseCase,
        deps.transactionManager,
        new DrizzleOrderRepository(deps.transactionManager.txAdapter),
      );
    },
  }),
};
```

### 6.4 共有型の管理

#### shared/に配置すべき型
```typescript
// shared/domain/value-objects.ts
export type Money = z.infer<typeof moneySchema>;
const moneySchema = z.object({
  amount: z.number().positive(),
  currency: z.enum(['USD', 'EUR', 'JPY']),
});

export const Money = {
  fromAmount: (amount: number, currency: string): Result<Money> => {
    return validateAndCreate(moneySchema, { amount, currency });
  },
};

// shared/domain/types.ts
export type EntityId<T> = string & { readonly _brand: T };
export type UserId = EntityId<'User'>;
export type OrderId = EntityId<'Order'>;
```

#### コンテキスト固有の型は公開しない
```typescript
// ❌ Bad: ドメインモデルを他コンテキストに公開
export type { UserModel } from "./domain/model";

// ✅ Good: 必要最小限の情報のみ公開
export type UserProfile = {
  id: UserId;
  name?: string;
  department?: string;
};
```

### 6.5 イベント駆動による疎結合化

#### イベントの定義
```typescript
// shared/events/types.ts
export interface DomainEvent<T = unknown> {
  id: string;
  type: string;
  occurredAt: Date;
  payload: T;
}

// order/domain/events.ts
export type OrderCreatedEvent = DomainEvent<{
  orderId: OrderId;
  userId: UserId;
  totalAmount: Money;
}>;
```

#### イベントバスの活用
```typescript
// shared/events/bus.ts
export interface EventBus {
  publish<T extends DomainEvent>(event: T): Promise<void>;
  subscribe<T extends DomainEvent>(
    eventType: string,
    handler: (event: T) => Promise<void>
  ): void;
}

// コンテキスト間の非同期連携
orderUseCase.on('OrderCreated', async (event) => {
  await notificationUseCase.sendOrderConfirmation(event.payload);
});
```

### 6.6 アンチパターンと対策

#### ❌ 循環依存
```typescript
// Bad: A → B → A の循環依存
// authz/usecase が order/usecase に依存
// order/usecase が authz/usecase に依存
```

**対策**：
- イベント駆動アーキテクチャの採用
- 共通インターフェースの抽出
- 依存の方向を一方向に整理

#### ❌ 過度な結合
```typescript
// Bad: 他コンテキストの内部実装に依存
import { UserRepository } from "../authz/domain/repository";
```

**対策**：
- UseCaseインターフェースのみを使用
- 必要な操作をUseCaseに追加

#### ❌ データの重複管理
```typescript
// Bad: 各コンテキストでUserデータを保持
// order context: { userId, userName, userEmail }
// payment context: { userId, userName, userAddress }
```

**対策**：
- 各コンテキストは必要最小限の情報のみ保持
- マスターデータは単一のコンテキストで管理
- 必要に応じて問い合わせ

## 7. エラーハンドリング

### 7.1 基本方針

- 例外は使わず`Result`型で表現
- エラーは適切な粒度で型定義
- ユーザー向けメッセージとログ用詳細を分離

### 7.2 エラー型の設計

```typescript
// レイヤーごとのエラー定義
export type DomainError =
  | { type: "ValidationError"; field: string; message: string }
  | { type: "BusinessRuleViolation"; rule: string; message: string };

export type UseCaseError =
  | { type: "InvalidInput"; message: string }
  | { type: "NotFound"; resource: string; id: string }
  | { type: "PermissionDenied"; message: string }
  | { type: "InternalError"; message: string };
```

## 8. 命名規則

### 8.1 ファイル名

- ケバブケース: `user-repository.ts`
- テストファイル: `[name].test.ts`
- 型定義専用: `types.ts`

### 8.2 クラス・インターフェース

- インターフェース: `UserRepository`
- 実装クラス: `DrizzleUserRepository`
- ユースケース: `AuthorizationUseCase` / `AuthorizationUseCaseImpl`

### 8.3 関数・メソッド

- キャメルケース: `getUserById`
- ファクトリ: `fromObject`, `create`
- 検証: `validate`, `canAccess`

## 9. ベストプラクティス

### 9.1 不変性の維持

```typescript
// Good
export type UserModel = Readonly<{
  id: UserId;
  name: string;
}>;

// Bad
export type UserModel = {
  id: UserId;
  name: string;
};
```

### 9.2 早期リターン

```typescript
// Good
async function getUser(id: string): Promise<Result<User, Error>> {
  const userId = UserId.fromString(id);
  if (!userId.success) {
    return Result.err(userId.error);
  }
  
  const user = await repo.findById(userId.value);
  if (!user.success) {
    return Result.err(user.error);
  }
  
  return Result.ok(user.value);
}
```

### 9.3 明示的な型定義

```typescript
// Good
export interface AuthorizationUseCase {
  listUsers: () => Promise<Result<UserId[], AuthzUserCaseError>>;
}

// Bad
export interface AuthorizationUseCase {
  listUsers: () => Promise<any>;
}
```

## 10. 禁止事項

1. **レイヤー違反**: 内側のレイヤーが外側のレイヤーに依存すること
2. **直接的な例外スロー**: `Result`型を使わずに例外を投げること
3. **any型の使用**: 必ず適切な型を定義すること
4. **ドメインモデルの直接公開**: 外部APIにドメインモデルをそのまま露出すること
5. **グローバル状態**: シングルトンやグローバル変数の使用

## 付録: チェックリスト

新しいコンテキストを追加する際のチェックリスト：

- [ ] ドメインモデルの定義
- [ ] リポジトリインターフェースの定義
- [ ] ユースケースインターフェースの定義
- [ ] インフラ層の実装
- [ ] module.tsでの公開設定
- [ ] ユースケーステストの作成
- [ ] DIコンテナへの登録
- [ ] ハンドラーの実装（必要に応じて）",
    "test:coverage": "vitest --coverage",
    "test:watch": "vitest --watch"
  }
}
```

#### カバレッジ目標
- ユースケース層：90%以上
- ドメイン層：80%以上（複雑なロジックがある場合）
- インフラ層：60%以上（統合テストで補完）

## 6. コンテキスト間連携

### 6.1 基本方針

- コンテキスト間は疎結合を保つ
- 他コンテキストへはUseCaseインターフェースを通じてアクセス
- 共有が必要な値オブジェクトは`shared/`に配置を検討
- 循環依存の禁止

### 6.2 依存関係の定義

#### 依存グラフの管理
```typescript
/**
 * コンテキスト間の依存関係を明示的に定義
 * 
 * 依存の方向：
 * main → order → authz
 *      ↘        ↗
 *        payment
 */
```

#### 依存関係の宣言
```typescript
// order/module.ts
export type ExternalDependencies = {
  authzUseCase: Authz.UseCase;
  paymentUseCase: Payment.UseCase;
};

export const externalDeps = {
  authz: defineDependency<Authz.UseCase>("Order.External.Authz"),
  payment: defineDependency<Payment.UseCase>("Order.External.Payment"),
};
```

### 6.3 実装例

#### 依存する側のコンテキスト
```typescript
// order/usecase/index.ts
export class OrderUseCaseImpl implements OrderUseCase {
  constructor(
    private readonly authzUseCase: Authz.UseCase,
    private readonly paymentUseCase: Payment.UseCase,
    // 内部依存...
  ) {}
  
  async createOrder(
    userId: Authz.UserId,  // 他コンテキストの型を使用
    items: OrderItem[]
  ): Promise<Result<OrderId, OrderError>> {
    // 認可チェック
    const canAccess = await this.authzUseCase.canAccess(userId, {
      order: { type: "order", id: "new" },
    });
    
    if (!canAccess.success || !canAccess.value.order.canWrite) {
      return Result.err({ type: "PermissionDenied" });
    }
    
    // 注文作成処理...
    
    // 支払い処理
    const payment = await this.paymentUseCase.processPayment({
      userId,
      amount: totalAmount,
      orderId: order.id,
    });
    
    if (!payment.success) {
      // ロールバック処理
      return Result.err({ type: "PaymentFailed" });
    }
    
    return Result.ok(order.id);
  }
}
```

#### モジュール定義での依存注入
```typescript
// order/module.ts
export const useCase = {
  token: useCaseToken,
  
  standard: defineImpl(useCaseToken, {
    dependencies: {
      // 外部依存
      authzUseCase: externalDeps.authz,
      paymentUseCase: externalDeps.payment,
      // 内部依存
      transactionManager: drizzlePgTransactionManager.token,
      orderRepository: orderRepositoryToken,
    },
    factory: (deps) => {
      return new OrderUseCaseImpl(
        deps.authzUseCase,
        deps.paymentUseCase,
        deps.transactionManager,
        new DrizzleOrderRepository(deps.transactionManager.txAdapter),
      );
    },
  }),
};
```

### 6.4 共有型の管理

#### shared/に配置すべき型
```typescript
// shared/domain/value-objects.ts
export type Money = z.infer<typeof moneySchema>;
const moneySchema = z.object({
  amount: z.number().positive(),
  currency: z.enum(['USD', 'EUR', 'JPY']),
});

export const Money = {
  fromAmount: (amount: number, currency: string): Result<Money> => {
    return validateAndCreate(moneySchema, { amount, currency });
  },
};

// shared/domain/types.ts
export type EntityId<T> = string & { readonly _brand: T };
export type UserId = EntityId<'User'>;
export type OrderId = EntityId<'Order'>;
```

#### コンテキスト固有の型は公開しない
```typescript
// ❌ Bad: ドメインモデルを他コンテキストに公開
export type { UserModel } from "./domain/model";

// ✅ Good: 必要最小限の情報のみ公開
export type UserProfile = {
  id: UserId;
  name?: string;
  department?: string;
};
```

### 6.5 イベント駆動による疎結合化

#### イベントの定義
```typescript
// shared/events/types.ts
export interface DomainEvent<T = unknown> {
  id: string;
  type: string;
  occurredAt: Date;
  payload: T;
}

// order/domain/events.ts
export type OrderCreatedEvent = DomainEvent<{
  orderId: OrderId;
  userId: UserId;
  totalAmount: Money;
}>;
```

#### イベントバスの活用
```typescript
// shared/events/bus.ts
export interface EventBus {
  publish<T extends DomainEvent>(event: T): Promise<void>;
  subscribe<T extends DomainEvent>(
    eventType: string,
    handler: (event: T) => Promise<void>
  ): void;
}

// コンテキスト間の非同期連携
orderUseCase.on('OrderCreated', async (event) => {
  await notificationUseCase.sendOrderConfirmation(event.payload);
});
```

### 6.6 アンチパターンと対策

#### ❌ 循環依存
```typescript
// Bad: A → B → A の循環依存
// authz/usecase が order/usecase に依存
// order/usecase が authz/usecase に依存
```

**対策**：
- イベント駆動アーキテクチャの採用
- 共通インターフェースの抽出
- 依存の方向を一方向に整理

#### ❌ 過度な結合
```typescript
// Bad: 他コンテキストの内部実装に依存
import { UserRepository } from "../authz/domain/repository";
```

**対策**：
- UseCaseインターフェースのみを使用
- 必要な操作をUseCaseに追加

#### ❌ データの重複管理
```typescript
// Bad: 各コンテキストでUserデータを保持
// order context: { userId, userName, userEmail }
// payment context: { userId, userName, userAddress }
```

**対策**：
- 各コンテキストは必要最小限の情報のみ保持
- マスターデータは単一のコンテキストで管理
- 必要に応じて問い合わせ

## 7. エラーハンドリング

### 7.1 基本方針

- 例外は使わず`Result`型で表現
- エラーは適切な粒度で型定義
- ユーザー向けメッセージとログ用詳細を分離

### 7.2 エラー型の設計

```typescript
// レイヤーごとのエラー定義
export type DomainError =
  | { type: "ValidationError"; field: string; message: string }
  | { type: "BusinessRuleViolation"; rule: string; message: string };

export type UseCaseError =
  | { type: "InvalidInput"; message: string }
  | { type: "NotFound"; resource: string; id: string }
  | { type: "PermissionDenied"; message: string }
  | { type: "InternalError"; message: string };
```

## 8. 命名規則

### 8.1 ファイル名

- ケバブケース: `user-repository.ts`
- テストファイル: `[name].test.ts`
- 型定義専用: `types.ts`

### 8.2 クラス・インターフェース

- インターフェース: `UserRepository`
- 実装クラス: `DrizzleUserRepository`
- ユースケース: `AuthorizationUseCase` / `AuthorizationUseCaseImpl`

### 8.3 関数・メソッド

- キャメルケース: `getUserById`
- ファクトリ: `fromObject`, `create`
- 検証: `validate`, `canAccess`

## 9. ベストプラクティス

### 9.1 不変性の維持

```typescript
// Good
export type UserModel = Readonly<{
  id: UserId;
  name: string;
}>;

// Bad
export type UserModel = {
  id: UserId;
  name: string;
};
```

### 9.2 早期リターン

```typescript
// Good
async function getUser(id: string): Promise<Result<User, Error>> {
  const userId = UserId.fromString(id);
  if (!userId.success) {
    return Result.err(userId.error);
  }
  
  const user = await repo.findById(userId.value);
  if (!user.success) {
    return Result.err(user.error);
  }
  
  return Result.ok(user.value);
}
```

### 9.3 明示的な型定義

```typescript
// Good
export interface AuthorizationUseCase {
  listUsers: () => Promise<Result<UserId[], AuthzUserCaseError>>;
}

// Bad
export interface AuthorizationUseCase {
  listUsers: () => Promise<any>;
}
```

## 10. 禁止事項

1. **レイヤー違反**: 内側のレイヤーが外側のレイヤーに依存すること
2. **直接的な例外スロー**: `Result`型を使わずに例外を投げること
3. **any型の使用**: 必ず適切な型を定義すること
4. **ドメインモデルの直接公開**: 外部APIにドメインモデルをそのまま露出すること
5. **グローバル状態**: シングルトンやグローバル変数の使用
