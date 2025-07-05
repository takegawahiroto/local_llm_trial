# OnionApps

モノレポ構成の統合アプリケーション。Node.js API、Python API、フロントエンドを含む。

## 開発環境セットアップ

### 必要なツール
- [mise](https://mise.jdx.dev/) - ランタイム管理
- Docker & Docker Compose - 開発環境

### セットアップ手順
```bash
# miseとランタイムのインストール
curl https://mise.run | sh
mise install

# 依存関係のインストール
pnpm install

# 環境変数の生成
pnpm generate-env:all

# Python API型定義の生成
pnpm generate-python-types:all

# 開発サーバーの起動
turbo dev
```

## 主要コマンド

### 開発
```bash
turbo dev           # 全サービス開発サーバー起動
turbo build         # ビルド
turbo test          # テスト実行
turbo check         # 型チェック・リント
```

### 環境設定管理
```bash
# 全サービス用環境変数生成
pnpm generate-env:all

# 特定サービス用環境変数生成
pnpm generate-env service development nodeApi
pnpm generate-env service development pythonApi

# Docker Compose用環境変数生成
pnpm generate-env:docker

# 環境変数テンプレート生成
pnpm generate-env template nodeApi
```

### API型定義生成
```bash
# Python API型定義生成
pnpm generate-python-types:all
pnpm generate-python-types python-api

# Internal API仕様生成
turbo generate-openapi
```

### Docker環境
```bash
# 全サービス起動
docker-compose up

# 特定サービス起動
docker-compose up localstack python-api

# ログ確認
docker-compose logs -f python-api
```

## プロジェクト構成

```
├── apps/                    # アプリケーション
│   ├── api/                 # Node.js API (Hono)
│   ├── python-api/          # Python API (FastAPI)
│   ├── document-parser/     # ドキュメント解析サービス
│   └── front/               # フロントエンド (React)
│
├── packages/                # 共有パッケージ
│   ├── core/                # ビジネスロジック・ドメインモデル
│   ├── basic-auth/          # 認証ライブラリ
│   ├── shared/              # 共通ユーティリティ
│   └── python-algo/         # Pythonアルゴリズム実装
│
├── config/                  # 型安全な環境設定
│   └── environments.ts      # 環境設定スキーマ
│
├── scripts/                 # 開発支援スクリプト
│   ├── generate-env.ts      # 環境変数生成
│   ├── generate-python-types.ts # Python型定義生成
│   └── fastapi-to-ts.py     # FastAPI→TypeScript変換
│
└── specs/                   # API仕様
    └── internal-api.v1.json # Internal API仕様
```

## サービス間通信

```
フロントエンド → Node.js API → Python API (HTTP)
             ↘ Docker/Batch ↗
```

### 通信方式
- **フロント↔Node.js**: Hono RPC（型安全）
- **Node.js↔Python**: HTTP API（OpenAPI型定義）
- **バッチ処理**: Docker実行またはAWS Batch

## 環境設定

### 開発環境
- LocalStack: AWS サービスモック
- 型安全な環境変数管理
- 自動生成される.envファイル

### 本番環境
- AWS SSM Parameter Store: 機密情報管理
- 環境別設定の自動切り替え

## API型定義

### Python API → TypeScript
```bash
# FastAPIからTypeScript型定義を自動生成
pnpm generate-python-types python-api
```

生成されたファイル: `packages/core/src/infra/ports/python-api-types.gen.ts`

### 使用例
```typescript
import { HttpPythonApiClient } from "@repo/core/infra/ports/http-python-api-client";

const client = new HttpPythonApiClient({
  baseUrl: "http://localhost:8002"
});

// 型安全なAPI呼び出し
const result = await client.chatCompletion(sessionId, {
  user_id: "user123",
  user_name: "Test User",
  user_department: "Engineering",
  user_message: "Hello",
  is_reloaded: false,
});
```

## トラブルシューティング

### よくある問題

1. **Python依存関係エラー**
   ```bash
   cd apps/python-api && uv sync
   cd apps/document-parser && uv sync
   ```

2. **型定義が見つからない**
   ```bash
   pnpm generate-python-types:all
   turbo build
   ```

3. **LocalStackが起動しない**
   ```bash
   docker-compose down
   docker-compose up localstack
   ```

4. **環境変数エラー**
   ```bash
   pnpm generate-env:all
   # 必要に応じて.env.localに機密情報を設定
   ```

## 詳細ドキュメント

- [開発ガイド](docs/DEVELOPMENT_GUIDE.md)
- [アーキテクチャ](docs/ARCHITECTURE.md)
- [コーディング規約](docs/CODING_CONVENSIONS.md)
- [ドメインモデリング](docs/DOMAIN_MODELING_GUIDE.md)
