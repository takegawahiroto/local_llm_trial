# アーキテクチャ・実装詳細

## ディレクトリ構造

```
docs/                             # ドキュメント
├── DEVELOPMENT_GUIDE.md          # 開発ガイド
├── DOMAIN_MODELING_GUIDE.md      # ドメインモデリングガイド
├── development/                  # 開発詳細ドキュメント
│   ├── ARCHITECTURE.md           # このファイル
│   └── STANDARDS.md              # テスト・エラー・DI・コーディング規約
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
│           ├── db-drizzle-pg/    # リポジトリのPostgreSQL実装
│           ├── db-dynamodb/      # リポジトリのDynamoDB実装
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

## Node.js アプリケーション（packages/）

packages/以下の各ディレクトリが個別のpackage.jsonを持つマルチパッケージ構造になっています。

> NOTE:
> 現時点では、ネイティブ・WASM拡張を持つ依存がある場合でも正しく使えるバンドラが存在せず、
> 1パッケージでは実行時の依存関係管理が複雑化するため。

### **core**パッケージ

個別アプリケーションのコアビジネスロジックを実装するパッケージです。オニオンアーキテクチャのドメイン・ユースケース・インフラ層の実装までを行います。

- **ドメイン層**: コアビジネスロジック、モデル、ドメインサービス
- **ユースケース層**: アプリケーションサービスとビジネスワークフロー
- **インフラストラクチャ層**: データベースアクセス、外部サービス、技術的関心事

### **shared** パッケージ

- **共有層**: 横断的関心事とユーティリティ。カスタムエラー、DI、ロギング、トランザクションなど
- **共有機能** : 個別のアプリケーションドメインに深く関係しない共有可能な機能
    - basicAuth: カスタマイズ可能なBasic認証機能の提供

### アプリケーションパッケージ

WebAPIやフロントエンド、CLIアプリケーションなどの個別アプリケーション実装は別パッケージとして、
ビジネスロジック部分は**core**パッケージのユースケース層を用いて実装する。

### ビルド/依存管理

- pnpm-workspaceを利用して、ワークスペース内の依存関係管理を行っています。
   - ワークスペース内の依存は利用元パッケージのpackage.json dependenciesなどに、"<packagename>": "workspace:^"と記述します
- バンドラはバックエンドについては`tsup`, フロントエンドは`vite`を利用します。
  - `tsup`の設定は`shared/package.json`等を参考にしてください。

## Python アプリケーション（python/）

pythonで実装された外部モジュールと連携を行うためのアプリケーション実装が必要な場合、このディレクトリ以下に格納する。
基本的な考え方として、ビジネスロジックはnodejs側に実装し、Python側の実装はnodejsアプリケーションと、
外部モジュールの橋渡しをするためだけのシンプルなアプリケーションとすること。
特別な要件(高頻度・低遅延なやり取り、大容量データの受け渡しなど)がない限り、nodejs <-> pythonアプリケーション間はHTTP API経由で連携を行う方針とする。

python側をFastAPIで実装する場合、`scripts/fastapi-to-ts.py`により、typescript用の型定義ファイル(openapi-typescript)の生成が可能。

### 開発時の連携確認

1. Python APIサーバーの起動確認（通常は別途起動）
2. Node.js APIから`/health`エンドポイントで疎通確認
3. 型定義の最新化（上記スクリプト実行）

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
