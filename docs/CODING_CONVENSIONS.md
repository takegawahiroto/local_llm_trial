# コーディング規約
## coreパッケージの実装
coreパッケージはオニオンアーキテクチャを採用し、以下の3層に分けて実装を行う

- ドメイン層: ビジネスロジックと状態を表現するドメインモデル、ドメインサービス、リポジトリ
- ユースケース層: アプリケーションロジックを定義し、ドメイン層のモデルやリポジトリを利用してビジネスワークフローを実装 
  - ポート層: ユースケースが利用する外部サービスを使った処理のインターフェースを定義
- インフラ層: ドメイン層/ユースケース層で定義されたインターフェースの具体的な実装を提供

ディレクトリ構造
```
core/
└── src/
    ├── index.ts                    # エクスポート用ファイル
    ├── config.ts                   # 外部から受け取る設定の定義と設定内容に応じたオブジェクト作成
    ├── domain/                     # ドメイン層
    │   └── {context}/              # ビジネスコンテキスト/まとまり
    │       ├── model.ts            # ドメインモデル
    │       ├── repository.ts       # リポジトリインターフェース
    │       ├── error.ts            # ドメインエラー
    │       └── index.ts            # エクスポート用ファイル
    │
    ├── ports/                      # ポート層
    │   └── {port-name}.ts          # ポートインターフェース定義
    │
    ├── usecase/                    # ユースケース層
    │   └── {usecase-name}.ts       # ユースケース実装
    │
    └── infra/                      # インフラ層: リポジトリ実装や外部サービス実装
        ├── db-dynamodb/            # リポジトリのDynamoDB実装
        └── {port-name}/            # 外部サービス実装（AI連携等）
            └── {xx-port-impl}.ts   # ポートの具体的な実装
```

アプリケーション(APIやバッチ、CLIなど)はcoreパッケージのユースケース層を利用して実装する。


### ドメイン層

#### 役割・責務
- ドメインモデル: ビジネスルールと状態を表現
- ドメインサービス: ビジネスロジックをカプセル化し、モデル間の操作を提供
- リポジトリ: 永続化とデータアクセスの抽象化

#### 型定義・実装

- 重要な値は値オブジェクトをブランド型を使用して定義する
```typescript
const userIdSchema = z.string().min(1, "User ID cannot be empty").brand<"UserId">();
export type UserId = z.infer<typeof userIdSchema>;
```

- モデルはzodスキーマを使用して定義
```typescript
import { z } from "zod";

const userModelSchema = z.object({
  id: userIdSchema,
  name: z.string().min(1, "Name cannot be empty"),
});

export type UserModel = Readonly<z.infer<typeof userModelSchema>>;
export type UserModelInput = z.input<typeof userModelSchema>;
```

- モデル生成/操作は純粋関数としてエクスポートする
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

- リポジトリはドメイン層のインターフェースとして定義。トランザクション操作が考えられるものは第一引数にTransactionHandleを受け取る
```typescript
import { Tx } from "../../shared"; // TransactionHandleのalias

export interface UserRepository {
  listUsers: (tx: Tx) => Promise<UserId[]>;
  getUserById: (tx: Tx, userId: UserId) => Promise<UserModel | null>;
  saveUser: (tx: Tx, user: UserModel) => Promise<void>;
}
```

### ユースケース層

#### 役割・責務
- アプリケーションロジックを定義・提供する
- トランザクション管理を行いながら、ドメイン層のモデル・リポジトリを用いて処理を実行する

#### ユースケースの定義
- ユースケースは関数として定義する
- 必要な依存は引数として受取、それを利用して処理を実行する
  - トランザクションやトランザクションが必要なリポジトリを扱う場合、TransactionManagerを受け取る

```typescript
import type { UserRepository } from "../../domain/user";
import type { UserValidationError, UserAlreadyExistsError } from "../../domain/user";
import type { TransactionManager } from "@repo/shared";

// 入力値はzodスキーマを使用して定義: Usecase層の入力はブランド型ではなく通常の型を使用
export const CreateUserInputSchema = z.object({
  id: z.string().min(1, "User ID cannot be empty").brand<"UserId">(),
  name: z.string().min(1, "Name cannot be empty"),
});

// 入力値型をz.inputで定義してエクスポート
export type UserModelInput = z.input<typeof CreateUserInputSchema>;

export const createUser = async ({
  input,
  userRepository,
}: {
  input: UserModelInput,
  userRepository, // 同じ依存は同じ名前で受け取る
}) => {
  const validation = CreateUserInputSchema.safeParse(input);
  if (!validation.success) {
    throw new UserValidationError("Invalid user input: " + validation.error.message);
    );
  }
  const user = UserModel.fromObject(validation.data);
  
  // トランザクションを開始し、リポジトリ操作を行う
  return transactionManager.executeInTx(async (tx) => {
    const existingUser = await userRepository.getUserById(tx, user.id);
    if (existingUser) {
      throw new UserAlreadyExistsError("User already exists");
    }
    await userRepository.saveUser(tx, user);
    return user;
  });
};

// 利用側
import { createUser } from "./usecases/user.js";

const deps = { // 依存の定義
  userRepository: ...,
  transactionManager: ...,
}

await createUser({
  input: { id: "123", name: "John Doe" },
  ...deps,
});
```

### インフラ層

#### 役割・責務
- ドメイン層/ユースケース層で定義されたインターフェース(Port)の具体的な実装を提供する
- TransactionHandle(Tx)を具体実装のトランザクションオブジェクトに変換するため、TransactionAdapterを受け取る必要がある

リポジトリ実装例:
```typescript
import type { Tx, TransactionAdapter } from "@repo/shared";
import type { DrizzlePgTransaction } from "@repo/shared/transaction/drizzle-pg";

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async listUsers(tx: Tx): Promise<UserId[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      return transaction
        ...;
    } catch (error) {
      ...;
    }
  }

  ...
}
```

---

## 一般的なコーディングスタイル
### 型安全性
- 可能な場合はランタイムチェックよりもコンパイル時の安全性を優先
- `any`型の仕様は避け、明示的な型定義を行か、本質的に型が不定の場合は、`zod`を用いてパースを行い、その結果を利用
- 状態や状態に伴うパラメータが存在するようなunion型を利用する

### テスト

#### テスト対象
- ユースケース層の公開インターフェース
- 複雑なロジックを持つドメイン層のモデル/関数
- 複雑な操作を行うインフラ層のリポジトリ

#### テスト範囲・方針
- 極力モックを使用せずに、Dockerやシミュレーターを使用することで実際のデータベース・外部APIとの統合テストを行う

#### テストファイル/実行
- 実装ファイルが存在するディレクトリに`*.test.ts`としてテストファイルを配置

#### テスト構造
- テストフレームワークは`vitest`を使用
- 論理的なグループ化のために**ネストしたdescribeブロック**を使用
- **記述的なテスト名**を記述（ビジネスロジックは日本語、技術的な内容は英語）
- **包括的なエッジケース**とエラー条件を含める

```typescript
describe("<コンテキスト名>.<Domain/UseCase/Infra>", () => {
  describe("<対象の実装クラス/モデル/ユースケース名>", () => {
    test("具体的な動作の説明", () => {
      // テスト実装
    });
  });
});
```

### エラーハンドリング
- 各層のロジック上重要なエラー(ユーザーに通知・個別にアクションを取ってもらう必要があるものなど)は**カスタムエラー**を定義し、適切な情報を含める。
- 各層でのエラー変換等は行わない。`domain/<context>/errors.ts`にエラーをまとめて定義。
- カスタムエラーを`@repo/shared`に定義されている`CustomErrorBase`を継承して定義する。

```typescript
// **カスタムエラー定義**
import { CustomErrorBase } from "@repo/shared";
class UserValidationError extends CustomErrorBase {
  // コンストラクタ不要！
}

// **カスタムエラーの使用例**
import { throwIfCustomError } from "@repo/shared";

try {
  await userUseCase.createUser(userData);
} catch (error) {
  if (error instanceof UserValidationError) {
    // エラーごとに個別の対処が必要な場合
  }
  // カスタムエラーは再throw, 及びそれ以外はErrorとしてthrow
  throwIfCustomError(error);
  throw new Error("Failed to create user", { cause: error });
}
```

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
  ...
}
```

