# プロジェクト概要

`@pkshatechnology/ags-swe-basic-auth` は、Basic認証機能を提供するライブラリパッケージです。

## パッケージの役割と責任
- Basic認証のユーザー管理（登録・認証・削除）
- パスワードハッシュ化とポリシー検証
- Honoフレームワーク用のBasic認証ミドルウェア
- 複数のデータストア（PostgreSQL/Drizzle、DynamoDB、Mock）への対応
- 認証情報のキャッシュ機能

## このパッケージが何を提供するか
- `BasicAuthService`: 認証サービスのコアクラス
- Hono用Basic認証ミドルウェア
- 各種インフラ実装（DB、パスワードハッシュ化、ポリシー）
- ユースケース関数（認証・登録・削除）

## 他のパッケージとの関係性
- `@pkshatechnology/ags-swe-shared`: 共通ライブラリ（TransactionManager、Logger等）に依存
- `hono`: Webフレームワーク（ピア依存）
- `drizzle-orm`: ORM（ピア依存）
- `argon2`: パスワードハッシュ化（ピア依存、オプショナル）

# ファイル構成

```
published/basic-auth/
├── dist/                          # ビルド出力ディレクトリ
├── node_modules/                  # 依存パッケージ
├── package.json                   # パッケージ設定
├── tsconfig.json                  # TypeScript設定
├── vitest.config.ts              # テスト設定
└── src/                          # ソースコード
    ├── index.ts                  # メインエクスポート
    ├── types.ts                  # 型定義とインターフェース
    ├── service.ts                # BasicAuthServiceクラスとユースケース
    ├── hono.ts                   # Hono用ミドルウェア
    ├── service.test.ts           # BasicAuthServiceのテスト
    ├── hono.test.ts              # Honoミドルウェアのテスト
    └── infra/                    # インフラ層実装
        ├── db-drizzle-pg.ts      # Drizzle ORM + PostgreSQL実装
        ├── db-dynamodb.ts        # DynamoDB実装
        ├── db-dynamodb.test.ts   # DynamoDBテスト
        ├── db-mock.ts            # Mock実装（テスト用）
        ├── password-hasher-argon2.ts     # Argon2パスワードハッシュ化
        └── password-policy-min8chars.ts  # 最低8文字のパスワードポリシー
```

### 各主要ファイルの役割
- `index.ts`: ライブラリのメインエクスポート（service, types, mock実装）
- `types.ts`: 認証結果、ユーザー認証情報、リポジトリインターフェース等の型定義
- `service.ts`: 認証サービスのメインロジックとユースケース関数
- `hono.ts`: Honoフレームワーク用のBasic認証ミドルウェア
- `infra/`: 各種インフラ実装（DB、ハッシュ化、ポリシー）

# 技術スタック

## 使用しているフレームワーク・ライブラリ
- **TypeScript**: 型安全な開発
- **Zod**: スキーマバリデーション
- **LRU Cache**: 認証情報キャッシュ
- **Hono**: Basic認証ミドルウェア（ピア依存）
- **Drizzle ORM**: PostgreSQL接続（ピア依存）
- **Argon2**: パスワードハッシュ化（ピア依存、オプショナル）

## 主要依存パッケージ
- `@pkshatechnology/ags-swe-shared`: プロジェクト共通ライブラリ
- `lru-cache`: LRUキャッシュ実装
- `zod`: バリデーション

## 開発依存パッケージ
- `vitest`: テストフレームワーク
- `typescript`: TypeScriptコンパイラ
- `@aws-sdk/*`: DynamoDB関連（開発時のみ）
- `@electric-sql/pglite`: PostgreSQL軽量実装（テスト用）

## ビルドツール・開発ツール
- TypeScript Compiler: ビルドとコード生成
- Vitest: ユニットテストとモック

# 開発タスク

## パッケージ固有の開発コマンド
```bash
# 開発モード（TypeScriptウォッチモード）
pnpm dev

# ビルド
pnpm build

# テスト実行
pnpm test

# 型チェック
pnpm check-types

# ビルド成果物削除
pnpm clean
```

## turboコマンドでの実行例
```bash
# 開発サーバー起動（依存関係を含む）
turbo dev --filter @pkshatechnology/ags-swe-basic-auth

# ビルド
turbo build --filter @pkshatechnology/ags-swe-basic-auth

# テスト実行
turbo test --filter @pkshatechnology/ags-swe-basic-auth

# 型チェック・リント
turbo check --filter @pkshatechnology/ags-swe-basic-auth
```

## 開発時に必要な手順
1. 依存するピア依存関係（hono、drizzle-orm、argon2）を利用する場合は、利用側プロジェクトでインストールが必要
2. データベースを使用する場合は、適切な実装（db-drizzle-pg.ts、db-dynamodb.ts）を選択
3. パスワードポリシーやハッシュ化方式をカスタマイズする場合は、対応するインフラ実装を提供

# テスト

## テストファイルの場所と構成
- `src/service.test.ts`: BasicAuthServiceクラスのテスト
- `src/hono.test.ts`: Honoミドルウェアのテスト  
- `src/infra/db-dynamodb.test.ts`: DynamDB実装のテスト

## テスト対象の説明
- **service.test.ts**: 認証・登録・削除機能、キャッシュ動作、エラーハンドリング
- **hono.test.ts**: Basic認証ミドルウェアの動作、リクエストコンテキストへの値設定
- **db-dynamodb.test.ts**: DynamoDB実装の CRUD操作

## テスト方針・モック化の考え方
- 外部依存（データベース、ハッシュ化）はモック実装（`db-mock.ts`等）を使用
- Vitest環境でNode.js環境をエミュレート
- 実際のデータベース接続は統合テスト時のみ実施
- ユニットテストでは各層を独立してテスト

## テストから除外するもの
- `db-drizzle-pg.ts`: 実際のPostgreSQL接続が必要なため、統合テストで実施
- `password-hasher-argon2.ts`: argon2ライブラリの動作確認は外部ライブラリのテスト範囲
- `password-policy-min8chars.ts`: シンプルなロジックのため個別テストなし（service.test.tsで間接的にテスト）