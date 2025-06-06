# 開発スタイルガイド

このドキュメントは、Node.js APIサービスで使用されているコーディング規約と開発パターンについて説明します。

## アーキテクチャ概要

このプロジェクトは**ドメイン駆動設計（DDD）**の原則に従い、クリーンアーキテクチャパターンを採用しています：

- **ドメイン層**: コアビジネスロジック、モデル、ドメインサービス
- **ユースケース層**: アプリケーションサービスとビジネスワークフロー
- **インフラストラクチャ層**: データベースアクセス、外部サービス、技術的関心事
- **共有層**: 横断的関心事とユーティリティ

## コード構成

### ディレクトリ構造

```
src/
├── {context}/          # ビジネスコンテキスト（例: user/, chat/）
│   ├── domain/         # ドメインモデル、リポジトリ、エラー
│   ├── usecase/        # アプリケーションサービスとビジネスロジック
│   ├── infra/          # インフラストラクチャ実装
│   └── index.ts        # 依存性注入の設定
├── shared/             # 共有実装(エラー、DIコンテナ、トランザクション)
└── schemas.ts          # データベーススキーマを全コンテキストからexport(マイグレーション生成用)
```

### ファイル命名規則

- **ファイル**: `kebab-case`（例: `user-repository.ts`, `permission-repository.ts`）
- **ディレクトリ**: `lowercase`（例: `authz/`, `drizzle-pg/`）
- **インデックスファイル**: クリーンなモジュールエクスポートのために使用（`index.ts`）

## ドメイン層

### 役割・責務
- **ドメインモデル**: ビジネスルールと状態を表現
- **ドメインサービス**: ビジネスロジックをカプセル化し、モデル間の操作を提供
- **リポジトリ**: 永続化とデータアクセスの抽象化

### 型定義・実装

**重要な値は値オブジェクトをブランド型を使用して定義する**
```typescript
declare const userIdBrand: unique symbol;
const userIdSchema = z.string().min(1, "User ID cannot be empty").brand<typeof userIdBrand>();
export type UserId = z.infer<typeof userIdSchema>;
```

**モデルはzodスキーマを使用して定義し、型はエクスポート:**
```typescript
import { z } from "zod";

const userModelSchema = z.object({
  id: userIdSchema,
  name: z.string().min(1, "Name cannot be empty"),
  department: z.string().optional(),
  position: z.string().optional(),
});

export type UserModel = Readonly<z.infer<typeof userModelSchema>>;
```

**モデル生成/操作は純粋関数としてエクスポートする**
```typescript
export const UserModel = {
  fromObject: (input: UserModelInput): UserModel => {
    const validation = userModelSchema.safeParse(input);
    if (!validation.success) {
      throw new UserDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },
  
  update: (user: UserModel, updates: Partial<UserModelInput>): UserModel => {
    ...
  },
};
```

**リポジトリはドメイン層のインターフェースとして定義。トランザクション操作が考えられるものは第一引数にTransactionHandleを受け取る**
```typescript
import { Tx } from "../../shared"; // TransactionHandleのalias

export interface UserRepository {
  listUsers: (tx: Tx) => Promise<UserId[]>;
  getUserById: (tx: Tx, userId: UserId) => Promise<UserModel | null>;
  saveUser: (tx: Tx, user: UserModel) => Promise<void>;
}
```

**カスタムエラー型を使用してドメイン固有のエラーを定義する**
```typescript
import { defineCustomError } from "../../shared";
export const UserDomainError = defineCustomError("UserDomainError", {
  ModelValidationError: true,
  UserNotFound: true,
  DatabaseError: true,
} as const);

// 型としても使用するため、同名の型をエクスポートする
export type UserDomainError = InstanceType<typeof UserDomainError>;
```

## ユースケース層
### 役割・責務
- コンテキスト外に公開されるロジックを定義・提供する
- 同コンテキストのドメイン層の操作、モデルの操作・トランザクション管理・永続化・他のユースケースとの連携を実行する

### ユースケースの定義

**ユースケース層のエラーを定義する**
```typescript
import { defineCustomError } from "../../shared";
export const UserUseCaseError = defineCustomError("UserUseCaseError", {
  UserAlreadyExists: true,
  ValidationError: true,
  PermissionDenied: true,
} as const);

// 型としても使用するため、同名の型をエクスポートする
export type UserUseCaseError = InstanceType<typeof UserUseCaseError>;
```

**ユースケースはインターフェースとして定義し公開する(利用元での依存注入用)**
```typescript
export interface UserUseCase {
  listUsers: () => Promise<UserId[]>;
  getUserById: (userId: UserId) => Promise<UserModel | null>;
  createUser: (userData: UserModelInput) => Promise<UserModel>;
}
```

**ユースケースの実装でトランザクションやトランザクションが必要なリポジトリを扱う場合、TransactionManagerを受け取る**
```typescript
import type { UserRepository } from "../domain/repository";
import type { UserDomainError } from "../domain/error";
import type { TransactionManager } from "../../shared";

export class UserUseCaseImpl implements UserUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly userRepository: UserRepository,
  ) {}

  ...

  private mapError(err: unknown): UserUseCaseError {
    if (err instanceof UserDomainError) {
      switch (err.code) {
        case UserDomainError.codes.ModelValidationError:
          return new UserUseCaseError(
            "Invalid user data",
            UserUseCaseError.codes.ValidationError,
            { cause: err }
          );
        case UserDomainError.codes.UserNotFound:
          return new UserUseCaseError(
            "User not found",
            UserUseCaseError.codes.UserNotFound
          );
        default:
          return new UserUseCaseError(
            "Domain error occurred",
            UserUseCaseError.codes.InternalError,
            { cause: err }
          );
      }
    }
    return new UserUseCaseError(
      "An unexpected error occurred",
      UserUseCaseError.codes.InternalError,
      { cause: err }
    );
  }

  async createUser(userData: UserModelInput): Promise<UserModel> {
    const user = UserModel.fromObject(userData);
    try {
      return this.transactionManager.executeInTx(async (tx) => {
        const existingUser = await this.userRepository.getUserById(tx, user.id);
        if (existingUser) {
          throw new UserUseCaseError(
            "User already exists", 
            UserUseCaseError.codes.UserAlreadyExists
          );
        }
        await this.userRepository.saveUser(tx, user);
        // ロールバックする場合はthrowが必要
        return user;
      });
    } catch(e) {
      // 個別にハンドリングすべきエラーがあれば、個別に処理
      if (e instanceof UserDomainError) {
        if (e.code === UserDomainError.codes.ModelValidationError) {
          ...
        }
      } else {
        // その他のエラーはユースケースエラーに変換
        throw this.mapError(e);
      }
    }
  }
}
```

## インフラ層
### 役割・責務
- ドメイン層/ユースケース層で定義されたインターフェース(Port)の具体的な実装を提供する
- TransactionHandle(Tx)を具体実装のトランザクションオブジェクトに変換するため、TransactionAdapterを受け取る必要がある

**リポジトリ実装例**
```typescript
import type { Tx, TransactionAdapter, DrizzlePgTransaction } from "../../../shared";

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async listUsers(tx: Tx): Promise<UserId[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      return transaction
        ...;
    } catch (error) {
      // 技術的エラーをドメインエラーに変換してスロー
      throw new UserDomainError("Failed to list users", UserDomainError.codes.DatabaseError, {
        cause: error,
      });
    }
  }

  ...
}
```

## エラーハンドリングガイドライン

### エラーの使い分け

各層で適切なエラー型を使用し、エラーの発生源と種類を明確にします：

**ドメイン層でのエラー**
```typescript
// ドメインルール違反やモデルのバリデーションエラー
throw new UserDomainError(
  "Invalid user data", 
  UserDomainError.codes.ModelValidationError
);
```

**ユースケース層でのエラー**
```typescript
// ビジネスロジックエラー（ドメインエラーをcauseに含める）
try {
  const user = UserModel.fromObject(userData);
} catch (error) {
  throw new UserUseCaseError(
    "Failed to create user model",
    UserUseCaseError.codes.ValidationError,
    { cause: error }
  );
}

// ユースケース固有のビジネスルール違反
if (existingUser) {
  throw new UserUseCaseError(
    "User with this email already exists",
    UserUseCaseError.codes.UserAlreadyExists
  );
}
```

**インフラ層でのエラー**
```typescript
// 技術的エラーをドメインエラーに変換
try {
  const result = await transaction.select().from(users);
} catch (error) {
  throw new UserDomainError(
    "Database query failed",
    UserDomainError.codes.DatabaseError,
    { cause: error }  // 元の技術的エラーを保持
  );
}
```

### エラーメッセージの指針

- **ユーザー向けメッセージ**: 日本語で具体的かつ分かりやすく
- **開発者向けメッセージ**: 英語で技術的詳細を含む
- **ログ出力時**: causeに含まれる元のエラーも含めて記録

## 依存注入とコンテキストのモジュール化

### 依存注入（DI）の方針
- コンストラクタ/引数による依存注入を使用し、実装コードにはDIコンテナ関連のマーカーや実装は含めない
- インスタンス生成や依存関係の解決のためにカスタムDIコンテナを使用

### DIコンテナの使用

カスタムDIコンテナを使用する。詳細は`src/shared/di.ts`を参照。
各コンテキストで`<topic>/module.ts`を作成し、UseCase層のみを公開する。

```typescript
import { defineDependency, defineProvider } from "../shared";

// 外部から注入されるべき依存の宣言
type Plugin = {
  someOp: () => Promise<void>;
};
export const plugin = defineDependency<Plugin>("User.Plugin");


// 依存の提供元を宣言
const usecaseToken = defineDependency<UserUseCase>("User.UseCase");
export const userUseCase = defineProvider(usecaseToken, {
  dependencies: { transactionManager, plugin },
  factory: ({ transactionManager, plugin }) => {
    return new UserUseCaseImpl(
      transactionManager,
      new DrizzlePgUserRepository(transactionManager.txAdapter),
    );
  },
});

// モジュール登録を容易に行うための関数
export const registerUserModule = (container: Container, args: { plugin: Plugin }) => {
  container.registerValue(plugin, args.plugin);
  container.registerProvider(userUseCase);
};
```

### DIコンテナの初期化/インスタンス利用
```typescript
import { drizzle } from "drizzle-orm/node-postgres";

import { DIContainer } from "../shared";
import { registerUserModule } from "./user/module";
import { registerDrizzlePgTransactionManager } from "../shared/transaction/drizzle-pg";

const config = process.env.NODE_ENV === "production" ? {
  // 本番環境の設定
} : {
  // 開発環境の設定
};
export const container = new DIContainer();
const db = drizzle(/* PostgreSQL connection */);
registerDrizzlePgTransactionManager(container, db);
registerUserModule(container, {
  plugin: {
    someOp: async () => { /* 実装 */ },
  },
});


// ユースケースの取得
import { userUseCase } from "./user/module";
import { container } from "../shared/di";
const userUseCase = await container.resolve(userUseCase);
```

## テスト規約
### テスト対象
- 各コンテキストのユースケース層の公開インターフェース
  - ユースケースでのテストで極力モックを使用せずに、Dockerやシミュレーターを使用することで実際のデータベースや外部サービスとの統合をテストする
- 複雑なロジックを持つドメイン層のモデル/関数
- 複雑な操作を行うインフラ層のリポジトリ

### テストファイル/実行
- 実装ファイルと同じディレクトリに`*.test.ts`ファイルを配置
- `(p)npm test`コマンドでテスト実行を行えるように設定する

### テスト構造
- 論理的なグループ化のために**ネストしたdescribeブロック**を使用
- **記述的なテスト名**を記述（ビジネスロジックは日本語、技術的な内容は英語）
- **包括的なエッジケース**とエラー条件を含める
- モックには**Vitest**フレームワークと`vi.fn()`を使用

```typescript
describe("<コンテキスト名>.<Domain/UseCase/Infra>", () => {
  describe("<対象の実装クラス/モデル/ユースケース名>", () => {
    test("具体的な動作の説明", () => {
      // テスト実装
    });
  });
});
```

## その他コーディング規約

### linter/formatter/型チェック
- linter/formatterはbiomeを利用する: `npx biome check`で実行し、エラーがあれば修正する。修正手順は以下の通り
  1. `npx biome format --fix`/`npx biome lint --fix`で自動修正可能なものは対応
  2. `npx biome check`で残りのエラーを確認し修正
- 型チェックはTypeScriptのコンパイル時に行われるため、`tsc --noEmit`で実行
- `(p)npm test`で`biome check`も自動実行されます。`(p)npm run check`でlint/format/型チェックのみ実行可能です。

### コメント

- パブリックインターフェースと複雑なロジックには**JSDocコメント**
- ビジネスロジックの説明には**日本語コメント**
- 技術的な実装詳細には**英語コメント**
- 自明なコメントは避け、「なぜ」に焦点を当てる

### コードドキュメント

```typescript
/**
 * ユーザーの権限を確認する
 * @param userId - 確認対象のユーザーID
 * @param resourceId - アクセス対象のリソースID
 * @returns 権限がある場合はtrue
 */
export async function checkPermission(userId: UserId, resourceId: ResourceId): Promise<boolean> {
  // 実装
}
```

### typescriptのみで使える文法の排除
- nodejsのstrip-typesを使用できるようにするため、型宣言以外のTypeScriptのみで使用できる文法は使用しない
  - `constructor(private readonly foo: Foo) {}`のようなコンストラクタの引数でのアクセス修飾子は使用しない
  - `namespace`は使用しない
  - `enum`は使用しない
  - デコレータ(`@Injectable()`など)は使用しない
  - 型しか利用しない`import`は`type`を付ける

### 非同期操作

- 安全な場合は並行操作に**Promise.all()**を使用
- 非同期コンテキストで適切なエラーハンドリングを実装
- メインスレッドでのブロッキング操作を回避

### メモリ管理

- ガベージコレクションされるべきオブジェクトの関連付けには**WeakMap**を使用
- try/finallyブロックでリソースをクリーンアップ
- 長時間実行されるプロセスでのメモリリークを回避

### 型安全性

- 可能な場合はランタイムチェックよりもコンパイル時の安全性を優先
- 厳密なTypeScript設定を使用
- ビジネスルール強制のために型システムを活用

---

このスタイルガイドは、すべての新しいコードで従うべきであり、リファクタリング時に既存のコードに段階的に適用する必要があります。
