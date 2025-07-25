# @repo/core パッケージ

## 1. プロジェクト概要

### パッケージの役割と責任
`@repo/core`は、アプリケーションのコアビジネスロジックを実装するTypescriptパッケージです。オニオンアーキテクチャ基づき、ビジネスルールとデータ操作の中核を担います。

docs/CODING_CONVENSIONS.md にオニオンアーキテクチャでアプリケーションをどのように記述するかのガイドラインがあります。

### このパッケージが何を提供するか
- ドメインオブジェクト（UserModel、SearchResultなど）の定義と操作
- ビジネスルールを実装したユースケース層
- 外部システムとのインテグレーションを抽象化したインフラ層
- 他のパッケージが依存するポート（インターフェース）の定義

### 他のパッケージとの関係性
- `packages/api`（Hono.js API）のビジネスロジックの実装基盤
- `packages/python-api`との連携のためのAPIクライアント実装
- `packages/front`で使用される型定義と共通ロジック
- インフラ層でDrizzle ORMによるデータベースアクセス機能を提供

## 2. ファイル構成

```
packages/core/
├── package.json              # パッケージ設定・依存関係
├── tsconfig.json            # TypeScript設定
├── vitest.config.ts         # テスト設定
├── dist/                    # ビルド出力
└── src/
    ├── index.ts             # 公開API エクスポート（usecase, config）
    ├── config.ts            # パッケージ設定
    ├── domain/              # ドメイン層
    │   ├── search/          # 検索ドメイン
    │   │   ├── model.ts     # SearchResultモデル定義
    │   │   ├── error.ts     # 検索関連エラー
    │   │   └── index.ts     # ドメインエクスポート
    │   └── user/            # ユーザードメイン
    │       ├── model.ts     # UserModelとUserId値オブジェクト
    │       ├── repository.ts # ユーザーリポジトリインターフェース
    │       ├── error.ts     # ユーザー関連エラー
    │       └── index.ts     # ドメインエクスポート
    ├── usecase/             # ユースケース層
    │   ├── user.ts          # ユーザー関連ビジネスロジック
    │   └── search.ts        # 検索関連ビジネスロジック
    ├── infra/               # インフラ層実装
    │   ├── db-drizzle-pg/   # PostgreSQL/DSQL データベース実装
    │   │   ├── schema.ts    # Drizzleスキーマ定義
    │   │   ├── user.ts      # ユーザーデータアクセス実装
    │   │   ├── config.ts    # DB設定
    │   │   └── test-utils.ts # テスト用ユーティリティ
    │   ├── algo-api/        # Python APIクライアント
    │   │   ├── api.ts       # APIクライアント実装
    │   │   └── mock.ts      # モック実装
    │   └── icon-generator/  # アイコン生成機能
    │       └── jdenticon-generator.ts # Jdenticonによるアイコン生成
    └── ports/               # ポート（インターフェース）定義
        ├── algo-api.ts      # Python API連携インターフェース
        ├── icon-generator.ts # アイコン生成インターフェース
        └── index.ts         # ポートエクスポート
```

## 3. 技術スタック

### 使用しているフレームワーク・ライブラリ
- **TypeScript**: 型安全性とモダンなJavaScript機能
- **Zod**: スキーマバリデーションとブランド型による値オブジェクト実装
- **Drizzle ORM**: PostgreSQL/DSQL用のType-safe ORM
- **Vitest**: 高速なテストランナー

### 依存パッケージの主要なもの
- `@pkshatechnology/ags-swe-*`: 内部共有パッケージ群
- `@aws-sdk/client-s3`, `@aws-sdk/dsql-signer`: AWS SDK
- `argon2`: パスワードハッシュ化
- `jdenticon`: アイコン生成ライブラリ
- `pg`: PostgreSQLクライアント

### ビルドツール・開発ツール
- TypeScriptコンパイラによるESModules出力
- Vitestによる単体テスト
- turboによる依存関係管理とビルド

## 4. 開発タスク

### パッケージ固有の開発コマンド
```bash
# 開発モード（型チェック付きウォッチ）
pnpm dev

# ビルド
pnpm build

# テスト実行
pnpm test

# 型チェック
pnpm check-types

# アルゴリズムAPIポート生成
pnpm gen
```

### turboコマンドでの実行例
```bash
# coreパッケージのみビルド
turbo build --filter @repo/core

# coreパッケージとその依存関係をテスト
turbo test --filter @repo/core

# coreパッケージの型チェック
turbo check-types --filter @repo/core
```

### 開発時に必要な手順
1. ドメインモデルの変更後は関連するテストの更新
2. インフラ層の実装変更時はスキーマ更新が必要な場合がある
3. ポート定義変更時は利用パッケージへの影響を確認

## 5. テスト

### テストファイルの場所と構成
- **ドメインテスト**: `src/domain/*/model.test.ts` - ドメインモデルのバリデーション
- **ユースケーステスト**: `src/usecase/*.test.ts` - ビジネスロジックの動作検証
- **インフラテスト**: `src/infra/*/*.test.ts` - データアクセス層のテスト

### テスト対象の説明
- **ドメインモデル**: 値オブジェクトの生成、バリデーション、不変性
- **ユースケース**: ビジネスルールの正確性、エラーハンドリング
- **インフラ層**: データベース操作、外部API呼び出し

### テスト方針・モック化の考え方
- ドメイン層は実オブジェクトでテスト（外部依存なし）
- ユースケース層はインフラ層をモック化してビジネスロジックに集中
- インフラ層は@electric-sql/pgliteによるインメモリDBでテスト
- 外部API（algo-api）はmock実装を使用

### テストから除外するもの
- 型定義ファイル（index.ts等のエクスポートのみ）
- 設定ファイル（config.ts）
- 理由: ビジネスロジックを含まず、コンパイル時に型安全性が保証される
