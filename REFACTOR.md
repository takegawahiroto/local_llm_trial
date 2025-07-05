# 提案する最終的なプロジェクト構成
以下は、保守性、拡張性、そしてチームでの開発効率を最大化することを目的とした、最終的なプロジェクト構成案です。

タスクランナーの統一: Turborepoとpnpm workspaceを用いて、Node.jsとPythonのタスクを同じコマンド体系で管理します。

ディレクトリ構造
.
├── apps/
│   ├── api/                  # Node.js: 外部向け・内部向けAPIサーバー (Hono)
│   ├── front/                # TypeScript: フロントエンド (React)
│   ├── document-parser/      # Python: 非同期ジョブを処理するワーカー
│   └── python-api/           # Python: AI/ML処理を提供するAPIサーバー (FastAPI)
│       ├── api_algo/
│       ├── tests/
│       ├── pyproject.toml    #   - Pythonの依存関係 (uv)
│       └── package.json      #   - Turborepoのタスクランナー用
│
├── packages/
│   ├── core/                 # TypeScript: ビジネスロジックのコア (ドメインモデル, ユースケースI/F, infra実装統合)
│   ├── basic-auth/           # TypeScript: 認証ライブラリ
│   ├── shared/               # TypeScript: 共有ユーティリティ
│   └── python-algo/          # Python: アルゴリズム実装 (Dockerビルド時のみ使用)
│
├── config/
│   └── environments.ts       # TypeScript: 型安全な環境設定の一元管理
│
├── scripts/
│   └── generate-env.ts       # Node.js: .envファイルを自動生成するスクリプト
│
├── specs/
│   └── internal-api.v1.yaml  # OpenAPI: 内部APIのスキーマ HonoのOpenAPI routeから生成
│
├── docker-compose.yml        # 開発環境の全サービスを定義
├── package.json              # モノレポ全体のスクリプト定義
├── pnpm-workspace.yaml       # pnpmワークスペース定義
└── turbo.json                # Turborepoのタスク依存関係定義

## アーキテクチャ変更の詳細

### 1. Python実装の分離とAPI化
**現在**: Node.js → spawn → Python プロセス
**変更後**: Node.js → HTTP API → Python FastAPI

- `packages/python-api-ai-module/python/` → `apps/python-api/`
- `packages/python-document-parser/python/` → `apps/document-parser/`
- Node.jsからのspawn実装を削除し、HTTP API通信に変更

### 2. インフラ実装の統合
- Python関連のinfra実装を`packages/core/src/infra/`に統合
- API通信、バッチジョブ送信、AWS Batchジョブ送信の実装に変更
- `basic-auth`パッケージは現状維持

### 3. Docker環境の統合
- 全サービス（Node.js API、Python API、フロントエンド、LocalStack）を`docker-compose.yml`で管理
- 結合テストはDocker環境で全サービス起動状態で実行

### 4. API仕様管理
- `specs/internal-api.v1.yaml`: Node.js → Python間のAPI仕様（hono-openapiで生成）
- Python側: FastAPIから既存のOpenAPI仕様を出力
- フロントエンド → Node.js API → Python API の通信フロー

### 5. 通信フロー
```
フロントエンド → Node.js API (Hono) → Python API (FastAPI)
             ↘ AWS Batch/Docker (バッチジョブ)   ↗
```

