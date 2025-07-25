## プロジェクト概要

`@repo/api`パッケージは、Hono.jsを使用したNode.js/TypeScript APIサーバーです。
APIルート定義に加えフロントエンドの静的ファイルも配信します。

HTTPサーバに関する機能のみの実装を行い、ビジネスロジックは`@repo/core`パッケージのユースケースに委譲します。

## ファイル構成

```
packages/api/
├── src/
│   ├── main.ts      # サーバーエントリーポイント、基本認証ユーザー設定
│   ├── app.ts       # Honoアプリケーション設定、APIルート定義、ミドルウェア
│   ├── config.ts    # 環境変数設定、依存性注入設定
│   └── types.ts     # 型エクスポート
├── package.json     # パッケージ設定、スクリプト定義
└── tsconfig.json    # TypeScript設定
```

## 技術スタック

- **Webフレームワーク**: nodejs/Hono.js
- **ビジネスロジック**: `@repo/core`パッケージ
- **静的ファイル配信**: フロントエンドアプリケーション
- **バリデーション**: Zod
- **テスト**: Vitest

## 開発タスク

### 基本コマンド（リポジトリルートから実行）
```bash
turbo dev --filter @repo/api
turbo build --filter @repo/api
turbo check --filter @repo/api
turbo test --filter @repo/api
```

## テスト

### テストファイル: `src/app.test.ts`

API層とミドルウェアの機能のみをテストし、ビジネスロジックはモック化しています。

#### テスト対象
- **ヘルスチェックエンドポイント**: `/health`の独自実装
- **認証設定**: Basic認証の適用範囲（`/health`は除外）
- **ログ設定**: アクセスログの出力範囲（`/health`は除外）
- **エラーハンドリング**: 非同期エラー発生時のサーバー継続稼働

#### テスト方針
- Zodバリデーションはユースケース層の定義をそのまま使用するためテスト対象外
- Basic認証、ログ、静的ファイル配信のフレームワーク機能はモック化
- API層固有の設定と実装のみを検証
