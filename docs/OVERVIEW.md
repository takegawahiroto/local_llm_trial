# プロジェクト/プロダクト概要

## 目的と目標

サンプルプロジェクトです。
アプリケーション開発の基本的な構造を示すことを目的としています

## 主要なユーザー

サンプルのため、特定のユーザーは想定していません。

## 主要な機能

- ユーザ認証: Basic認証によるユーザ認証機能
- ユーザプロファイル管理: ユーザ情報の登録・更新

## システムアーキテクチャ

```mermaid
graph TB
    User[ユーザー] --> ALB[Application Load Balancer]
    
    ALB --> APILambda
    
    subgraph Lambda ["Lambda Functions"]
        APILambda[API Lambda<br/>Node.js/Hono] --> PythonLambda[Python Lambda<br/>FastAPI]
    end
    
    APILambda --> DSQL[(DSQL<br/>PostgreSQL)] 
```


## ソフトウェアスタック
- 開発環境
  - mise: 開発用のランタイム管理
  - pnpm: nodejsのパッケージマネージャー
  - uv: Pythonのパッケージマネージャー
  - turborepo: モノレポ管理ツール, ビルド・タスク実行で利用

- メインバックエンド: Node.js, Typescript
  - Webフレームワーク: Hono
  - ORM: Drizzle ORM(PostgreSQL, DSQL/PGlite)
  - テスト: Vitest
  - リンター・フォーマッター: Biome

- バックエンド(アルゴリズム/AI関連): Python
  - Webフレームワーク: FastAPI
  - リンター・フォーマッター: Ruff
  - 型チェック: basedpyright
  - テスト: pytest

- フロントエンド: React, Typescript
  - ルーティング: TanStack Router
  - CSS: TailwindCSS
  - ビルドツール: Vite
  - テスト: Vitest
  - リンター・フォーマッター: Biome

- インフラ: AWS CDK による IaC
  - テスト: Vitest
  - リンター・フォーマッター: Biome


## 開発環境・ツール
### セットアップ
```bash
curl https://mise.run | sh # miseのインストール（まだの場合）
mise install

pnpm npm-login # CodeArtifactの認証が必要です。AGS-SWE以外の方はこの後説明する追加手順が必要です
pnpm install   # @ags-swe/xxx パッケージがpnpmのキャッシュに入れば、バージョンを変えない限り`pnpm npm-login`は不要です
```

#### AGS-SWE以外の方が利用する場合
AGS SWE以外のユーザがローカル環境を利用する場合、.aws/credentialsに以下の設定を追加して下さい
```ini
[profile pksha-step]
region     = ap-northeast-1
mfa_serial = arn:aws:iam::737467457753:mfa/<your-iam-user-name>
aws_access_key_id = <your_access_key_id>
aws_secret_access_key = <your_secret_access_key>

[profile ags-shared-packages]
source_profile = pksha-step
mfa_serial = arn:aws:iam::737467457753:mfa/<your-iam-user-name>
role_arn       = arn:aws:iam::039612869228:role/read-package-only
```


### 主な開発タスク
依存関係が適切に実行されるturboコマンドを使用すること
```bash
turbo dev         # 開発サーバー起動
turbo build       # typescriptビルドやコード生成
turbo test        # テスト実行
turbo check       # lint・format・型チェック

# 特定パッケージのみ実行する場合, --filter <package-name> を使用
turbo build --filter @repo/core
```

## リポジトリ構造
各パッケージ内の詳細な構造は、各パッケージのCLAUDE.mdを参照してください。

```
├── packages/                   # アプリケーションパッケージ
│   ├── cdk/                    # AWS CDK インフラコード
│   ├── core/                   # Typescript コアビジネスロジック: docs/CODING_CONVENSIONS.md
│   │   ├── src/domain/         #   ドメイン層
│   │   ├── src/usecase/        #   ユースケース層
│   │   └── src/infra/          #   インフラ層
│   ├── api/                    # Hono.js API アプリケーション
│   ├── front/                  # React/Tanstack Router フロントエンドアプリケーション
│   ├── python-api/             # Python APIアプリケーション
│   └── tests/                  # 統合テストパッケージ
│
├── docs/                       # プロジェクトドキュメント
│   ├── OVERVIEW.md             # このファイル
│   ├── CODING_CONVENSIONS.md   # コーディング規約
│   └── PYTHON_INTEROP.md       # Python連携ドキュメント
│
├── docker/                     # Docker関連ファイル
│   ├── Dockerfile              # ルートDockerfile
│   └── docker-compose.dev.yml  # 開発用Docker Compose設定
│
├── scripts/                    # 開発・運用スクリプト
├── .mcp.json                   # MCP サーバー設定
├── mise.toml                   # 開発環境設定
├── turbo.jsonc                 # Turborepo 設定
├── package.json                # ルートパッケージ設定
├── pnpm-workspace.yaml         # pnpm ワークスペース設定
└── docker-compose.yml          # 開発環境 Docker 設定
```

## テスト方針
- 各パッケージ内にはユニットテストを配置し、外部依存はモック化して実行
- 結合テストは `packages/tests` に配置し、実際のAPIやデータベースと連携して実行
- E2Eテストは
