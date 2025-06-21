# 開発ガイド

## 開発環境セットアップ

### 必要なツール
1. **mise**: ランタイム管理（Node.js, Python, pnpm, uvを自動インストール）
2. **pnpm**: Node.js パッケージ管理
3. **uv**: Python 依存関係管理

### セットアップ手順
```bash
# 1. miseのインストール（まだの場合）
curl https://mise.run | sh

# 2. プロジェクトルートでランタイムをインストール
mise install

# 3. Node.js依存関係のインストール
mise install-deps
```

### 開発コマンド
```bash
# 全体チェック（型生成→型チェック→lint）
mise run check

# 全体テスト実行
mise run test

# コード生成のみ実行
mise run gen
```

## 開発フロー
新規機能・追加開発を行う場合には以下の手順で進めること

1. 仕様確認: 開発対象の機能について`docs/domain-modeling/`以下の関連ドキュメントを確認する
  - 仕様が定義されていない場合、`docs/DOMAIN_MODELING_GUIDE.md`を参照し、モデリングセッションの実施・仕様修正の提案を行う
2. テスト作成: 新規機能開発・変更の場合、[テスト規約](#テスト規約)に従い、主要なテストケースを実装に先立って作成する
3. 実装: 以下のコーディング規約に従ってコードを実装する
  - Node.js側（packages/）の実装
  - 必要に応じてPython側（python/）の実装
  - API連携部分の型定義生成・更新
4. テスト追加/修正: 実装内容に基づき追加テストが必要な場合はテストを追加・修正する
5. テスト実行: テスト/lint/formatを実行し、すべてが通過するまで修正を行う

## コード構成

### ディレクトリ構造
```
docs/                             # ドキュメント
├── DEVELOPMENT_GUIDE.md          # 開発ガイド
├── DOMAIN_MODELING_GUIDE.md      # ドメインモデリングガイド
└── domain-modeling/              # ドメインモデリング結果

packages/                         # Node.js アプリケーション（モノレポ）
├── shared/                       # sharedパッケージ
├── core/                         # ビジネスロジック実装
│   └── src/                      # ドメイン駆動設計に基づくコア実装
│       ├── index.ts              # 外部への公開パッケージ
│       ├── deps.ts               # 依存関係を定義したファイル
│       ├── domain/               # ドメイン層
│       │   ├── {context}/        # ビジネスコンテキスト
│       │   │   ├── model.ts      # ドメインモデル
│       │   │   ├── repository.ts # リポジトリインターフェース
│       │   │   ├── error.ts      # ドメインエラー
│       │   │   └── index.ts      # エクスポート
│       │   └── index.ts          # 依存性定義
│       ├── usecase/              # ユースケース層
│       │   ├── {usecase-name}.ts # ユースケース実装
│       │   └── ports/            # 外部サービスインターフェース
│       └── infra/                # インフラ層
│           ├── db-drizzle-pg/    # PostgreSQL実装
│           └── ports/            # 外部サービス実装（AI連携等）
└── api/                          # Web API実装
    └── src/                      # Hono.jsベースのREST API
python/                           # Python アプリケーション
├── api/                          # FastAPI ベースのAI処理API
└── ext-algo/                     # AI・機械学習アルゴリズム実装
scripts/                          # 開発支援スクリプト
├── fastapi-to-ts.py              # Python API → TypeScript型定義生成
└── ...                           # その他開発ツール
mise.toml                         # 開発環境設定
pnpm-workspace.yaml               # モノレポ設定
```

### Node.js アプリケーション（packages/）
packages/以下の各ディレクトリが個別のpackage.jsonを持つマルチパッケージ構造になっています。

> NOTE:
> 現時点では、ネイティブ・WASM拡張を持つ依存がある場合でも正しく使えるバンドラが存在せず、
> 1パッケージでは実行時の依存関係管理が複雑化するため。

#### **core**パッケージ: 
個別アプリケーションのコアビジネスロジックを実装するパッケージです。オニオンアーキテクチャのドメイン・ユースケース・インフラ層の実装までを行います。
- **ドメイン層**: コアビジネスロジック、モデル、ドメインサービス
- **ユースケース層**: アプリケーションサービスとビジネスワークフロー
- **インフラストラクチャ層**: データベースアクセス、外部サービス、技術的関心事

#### **shared** パッケージ:
- **共有層**: 横断的関心事とユーティリティ。カスタムエラー、DI、ロギング、トランザクションなど
- **共有機能** : 個別のアプリケーションドメインに深く関係しない共有可能な機能
    - basicAuth: カスタマイズ可能なBasic認証機能の提供

#### アプリケーションパッケージ:
WebAPIやフロントエンド、CLIアプリケーションなどの個別アプリケーション実装は別パッケージとして、
ビジネスロジック部分は**core**パッケージのユースケース層を用いて実装する。

#### ビルド/依存管理
- pnpm-workspaceを利用して、ワークスペース内の依存関係管理を行っています。
   - ワークスペース内の依存は利用元パッケージのpackage.json dependenciesなどに、"<packagename>": "workspace:^"と記述します
- バンドラはバックエンドについては`tsup`, フロントエンドは`vite`を利用します。
  - `tsup`の設定は`shared/package.json`等を参考にしてください。

### Python アプリケーション（python/）
pythonで実装された外部モジュールと連携を行うためのアプリケーション実装が必要な場合、このディレクトリ以下に格納する。
基本的な考え方として、ビジネスロジックはnodejs側に実装し、Python側の実装はnodejsアプリケーションと、
外部モジュールの橋渡しをするためだけのシンプルなアプリケーションとすること。
特別な要件(高頻度・低遅延なやり取り、大容量データの受け渡しなど)がない限り、nodejs <-> pythonアプリケーション間はHTTP API経由で連携を行う方針とする。

python側をFastAPIで実装する場合、`scripts/fastapi-to-ts.py`により、typescript用の型定義ファイル(openapi-typescript)の生成が可能。

---

## coreパッケージの実装
### ドメイン層

#### 役割・責務
- **ドメインモデル**: ビジネスルールと状態を表現
- **ドメインサービス**: ビジネスロジックをカプセル化し、モデル間の操作を提供
- **リポジトリ**: 永続化とデータアクセスの抽象化

#### 型定義・実装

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
});

export type UserModel = Readonly<z.infer<typeof userModelSchema>>;
export type UserModelInput = z.input<typeof userModelSchema>;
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

### ユースケース層
#### 役割・責務
- アプリケーションロジックを定義・提供する
- トランザクション管理を行いながら、ドメイン層のモデル・リポジトリを用いて処理を実行する

#### ユースケースの定義

**ユースケースでトランザクションやトランザクションが必要なリポジトリを扱う場合、TransactionManagerを受け取る**
```typescript
import type { UserRepository } from "@/domain/user";
import type { UserDomainError } from "@/domain/user";
import type { TransactionManager } from "@shared";

export class UserUseCaseImpl implements UserUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly userRepository: UserRepository,
  ) {}

  ...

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
      if (e instanceof UserValidationError) {
        ...
      } else {
        // その他エラーはErrorとしてthrow
        throw new Error("Failed to create user", { cause: e });
      }
    }
  }
}
```

### インフラ層
#### 役割・責務
- ドメイン層/ユースケース層で定義されたインターフェース(Port)の具体的な実装を提供する
- TransactionHandle(Tx)を具体実装のトランザクションオブジェクトに変換するため、TransactionAdapterを受け取る必要がある

**リポジトリ実装例**
```typescript
import type { Tx, TransactionAdapter } from "@shared";
import type { DrizzlePgTransaction } from "./transaction";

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

## エラーハンドリングガイドライン

### エラーの使い分け

オニオンアーキテクチャの層分割に若干違反することにはなるが、以下の方針として、
エラー変換による丸め込みやボイラープレート化を避ける

- 各層のロジック上重要なエラー(ユーザーに通知・個別にアクションを取ってもらう必要があるものなど)は**カスタムエラー**を定義し、適切な情報を含める
- 各層でのエラー変換等は行わない。`domain/<context>/errors.ts`に各層で利用するエラーをまとめて定義し、モジュール(index.ts)でエクスポートする
- カスタムエラーを`shared/error.ts`に定義されている`CustomErrorBase`を継承して定義する。これによりusecase層での再throwが`throwIfCustomError`を使うことで容易になる。


**カスタムエラー定義**
```typescript
import { CustomErrorBase } from "@shared";
// 個別処置やエラーコード返却が必要などの重要なエラーはカスタムエラーを定義
// 命名は `<Context><エラー状況>Error`とし、`Domain`/`UseCase`/`Infra`などは入れない
class UserValidationError extends CustomErrorBase {
  // コンストラクタ不要！
}
throw new UserValidationError("Invalid user data");
```

**カスタムエラーのハンドリング**
```typescript
import { throwIfCustomError } from "@shared";

try {
  await userUseCase.createUser(userData);
} catch (error) {
  // エラーごとに個別の対処が必要な場合
  if (error instanceof UserValidationError) {
    // ...
  }
  // カスタムエラーを再throwするのみの場合
  throwIfCustomError(error);
  // その他エラーはErrorをthrow
  throw new Error("Failed to create user", { cause: error });
}
```

## 依存注入とコンテキストのモジュール化

### 依存注入（DI）の方針
- コンストラクタ/引数による依存注入を使用し、実装コードにはDIコンテナ関連のマーカーや実装は含めない
- インスタンス生成や依存関係の解決のためにカスタムDIコンテナを使用することも可能
  - DI自体の実現にDIコンテナの利用は必須ではない。テストコードや複数環境向けの初期化など複数箇所にインスタンス生成(new)コードを分散させることを避けるためのもの

### DIコンテナの使用

カスタムDIコンテナを使用する。詳細は`packages/shared/src/di.ts`を参照。

#### 依存の定義と提供
deps.tsなどを作成して、依存解決のためのトークンを定義し、利用可能な実装を提供する。
```typescript
import { defineDependency, defineProvider } from "@/shared";

// 外部から注入されるべき依存の宣言
type Plugin = {
  someOp: () => Promise<void>;
};
export const plugin = defineDependency<Plugin>("User.Plugin");


const usecaseToken = defineDependency<UserUseCase>("User.UseCase");

// 依存の提供元を宣言: 命名は`xxxProvider`
export const userUseCaseProvider = defineProvider(usecaseToken, {
  dependencies: { transactionManager, plugin },
  factory: ({ transactionManager, plugin }) => {
    return new UserUseCaseImpl(
      transactionManager,
      new DrizzlePgUserRepository(transactionManager.txAdapter),
    );
  },
});

// 登録を容易に行うための関数
export const registerUserUseCase = (container: Container, args: { plugin: Plugin }) => {
  container.registerValue(plugin, args.plugin);
  container.registerProvider(userUseCase);
};
```

### DIコンテナの初期化/インスタンス利用
```typescript
import { drizzle } from "drizzle-orm/node-postgres";

import { DIContainer } from "../shared";
import { registerUserModule } from "./user/deps";
import { registerDrizzlePgTransactionManager } from "@/infra/db-drizzle-pg/transaction";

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
import { userUseCaseProvider } from "@/usecase/deps";
import { container } from "../shared/di";
const userUseCase = await container.resolve(userUseCaseProvider);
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
### 開発時の連携確認

1. Python APIサーバーの起動確認（通常は別途起動）
2. Node.js APIから`/health`エンドポイントで疎通確認
3. 型定義の最新化（上記スクリプト実行）

## その他コーディング規約

### linter/formatter/型チェック
- テスト実行時に自動的に実行される。エラーが発生した場合は、内容を確認して改修を行うこと。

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

### メモリ管理

- ガベージコレクションされるべきオブジェクトの関連付けには**WeakMap**を使用
- try/finallyブロックでリソースをクリーンアップ
- 長時間実行されるプロセスでのメモリリークを回避

### 型安全性

- 可能な場合はランタイムチェックよりもコンパイル時の安全性を優先
- 厳密なTypeScript設定を使用
- ビジネスルール強制のために型システムを活用

---

このガイドは、すべての新しいコードで従うべきであり、リファクタリング時に既存のコードに段階的に適用する必要があります。
