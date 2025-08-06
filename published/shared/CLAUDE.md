# @pkshatechnology/ags-swe-shared

## 1. プロジェクト概要

このパッケージは、アプリケーション全体で共通して使用されるユーティリティとインターフェースを提供する共有ライブラリです。

### パッケージの役割と責任
- カスタムエラーハンドリングの基盤提供
- 依存性注入（DI）コンテナの実装
- ロギング機能の提供
- トランザクション管理の抽象化（DynamoDB、Drizzle ORM対応）
- 設定管理とスキーマ変換（Zod → Pydantic）
- JSON型安全なパース・ストリング化

### 他のパッケージとの関係性
- `@repo/core`、`@repo/api`、`@repo/front` など、プロジェクト内の全パッケージから利用される
- 外部公開パッケージとして `@pkshatechnology/ags-swe-shared` の名前でnpmパッケージとして公開可能
- 必要な依存関係はpeerDependenciesとして定義し、利用側で選択的にインストール

## 2. ファイル構成

```
published/shared/
├── src/
│   ├── index.ts              # 全エクスポートのエントリーポイント
│   ├── error.ts              # カスタムエラー基底クラス
│   ├── error.test.ts         # エラーハンドリングのテスト
│   ├── config.ts             # 設定管理・スキーマ変換ユーティリティ
│   ├── di.ts                 # 依存性注入コンテナ実装
│   ├── di.test.ts            # DIコンテナのテスト
│   ├── json.ts               # 型安全なJSON操作ユーティリティ
│   ├── json.test.ts          # JSONユーティリティのテスト
│   ├── logging.ts            # Winston基盤のロギング
│   ├── transaction.ts        # トランザクション管理の共通インターフェース
│   └── transaction/
│       ├── drizzle-pg.ts     # Drizzle ORM (PostgreSQL) 用トランザクション実装
│       └── dynamodb.ts       # DynamoDB用トランザクション実装
├── scripts/
│   └── fastapi-to-ts.py      # FastAPIスキーマからTypeScript型を生成するCLIツール
├── package.json              # パッケージ設定
├── tsconfig.json             # TypeScript設定
├── tsconfig.base.json        # 共有TypeScript基本設定
└── vitest.config.ts          # Vitest設定
```

## 3. 技術スタック

### 使用しているフレームワーク・ライブラリ
- **winston**: ロギングライブラリ
- **zod**: スキーマバリデーション（必須依存）

### 依存パッケージ（peerDependencies - オプショナル）
- **@aws-sdk/client-dynamodb**: DynamoDBクライアント
- **@aws-sdk/lib-dynamodb**: DynamoDB Document Client
- **drizzle-orm**: PostgreSQL等のORM
- **hono**: Webフレームワーク（エラーハンドリング連携用）
- **@anatine/zod-mock**: Zodスキーマからモックデータ生成
- **zod-to-json-schema**: ZodスキーマからJSON Schema変換

### ビルドツール・開発ツール
- **TypeScript**: 型定義と型安全性
- **Vitest**: テストフレームワーク
- **tsc**: TypeScriptコンパイラ（ESM形式でビルド）

## 4. 開発タスク

### パッケージ固有の開発コマンド
```bash
# ビルド（distディレクトリに出力）
pnpm build

# 開発モード（ファイル変更監視）
pnpm dev

# テスト実行
pnpm test

# 型チェック
pnpm check-types

# ビルド成果物のクリーン
pnpm clean
```

### turboコマンドでの実行例
```bash
# ビルド
turbo build --filter @pkshatechnology/ags-swe-shared

# テスト
turbo test --filter @pkshatechnology/ags-swe-shared

# 型チェック
turbo check --filter @pkshatechnology/ags-swe-shared
```

### 開発時に必要な手順
1. 必要なpeerDependenciesを利用側でインストール
2. `pnpm build` でdistディレクトリにビルド成果物を生成
3. 他パッケージから `@pkshatechnology/ags-swe-shared` として参照

## 5. テスト

### テストファイルの場所と構成
- `src/*.test.ts`: 各モジュールのユニットテスト
- Vitest設定: `vitest.config.ts`

### テスト対象の説明
- **error.test.ts**: カスタムエラークラスの継承、スタックトレース、エラーハンドリングユーティリティ
- **di.test.ts**: DIコンテナの登録・解決、シングルトン管理、循環依存検出
- **json.test.ts**: 型安全なパース・ストリング化、エラーハンドリング

### テスト方針・モック化の考え方
- 外部依存（AWS SDK、データベース接続）は実際には使用せず、インターフェースのみを提供
- 各機能は独立してテスト可能な設計
- DIコンテナは循環依存やエラーケースも含めて網羅的にテスト

### テストから除外するもの
- `transaction/` 配下の実装: 実際のDB接続が必要なため、統合テストで検証
- `logging.ts`: Winston自体の動作検証は行わず、設定のみ提供
- `scripts/fastapi-to-ts.py`: Python CLIツールのため、別途手動テスト
