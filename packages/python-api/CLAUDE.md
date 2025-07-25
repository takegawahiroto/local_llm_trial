# packages/python-api

## 1. プロジェクト概要

### パッケージの役割と責任
Python APIパッケージは、FastAPIを使用したバックエンドAPIアプリケーションを提供します。主にアルゴリズム処理やAI関連の機能を担当し、Node.jsのメインAPIから呼び出されるマイクロサービスとして動作します。

### このパッケージが何を提供するか
- 型安全なRPC API（Zodスキーマから自動生成）
- 検索機能のダミー実装
- FastAPIベースのRESTfulエンドポイント
- ヘルスチェック機能
- CORS設定（開発環境用）

### 他のパッケージとの関係性
- `@repo/core`パッケージ: ビジネスロジックの実装を参照・呼び出し
- Zodスキーマから自動生成されたPydantic設定とRPCモデルを使用
- Node.js APIアプリケーション（`@repo/api`）からのRPC呼び出しを受ける

## 2. ファイル構成

```
packages/python-api/
├── package.json           # Node.js パッケージ設定（TypeScript生成用）
├── pyproject.toml         # Python プロジェクト設定・依存関係
├── uv.lock                # uv によるロックファイル
├── config-schema.ts       # Zodスキーマ定義・Pydantic設定生成
├── run.sh                 # 開発サーバー起動スクリプト
├── python_api/            # メインPythonパッケージ
│   ├── app.py             # FastAPI アプリケーション定義
│   ├── handlers.py        # RPCハンドラー実装
│   └── generated/         # 自動生成されるファイル
│       ├── settings.py    # Pydantic設定クラス
│       └── rpc/           # RPC関連の生成コード
│           ├── models.py  # Pydanticモデル定義
│           ├── router.py  # FastAPIルーター
│           └── templates/ # コード生成テンプレート
└── tests/                 # テストファイル（現在は空）
```

## 3. 技術スタック

### 使用しているフレームワーク・ライブラリ
- **FastAPI**: Webフレームワーク
- **Pydantic**: データバリデーション・設定管理
- **uvicorn**: ASGIサーバー
- **boto3**: AWS SDK（S3アクセス用）
- **python-dotenv**: 環境変数管理

### 依存パッケージの主要なもの
```toml
# Runtime Dependencies
fastapi = ">=0.115.12"
pydantic = ">=2.11.5"
pydantic-settings = ">=2.9.1"
uvicorn = ">=0.34.3"
boto3 = ">=1.35.0"

# Development Tools
ruff = ">=0.12.0"         # リンター・フォーマッター
basedpyright = ">=1.29.5" # 型チェッカー
pytest = ">=8.0.0"        # テストフレームワーク
```

### ビルドツール・開発ツール
- **uv**: Pythonパッケージマネージャー・依存関係管理
- **tsx**: TypeScript実行環境（設定生成用）
- **turbo**: モノレポタスクランナー

## 4. 開発タスク

### パッケージ固有の開発コマンド
```bash
# 開発サーバー起動
pnpm dev                    # 自動リロード付きでサーバー起動

# Python依存関係管理
pnpm install-python        # Python依存関係の同期

# コード生成
pnpm gen                   # Zodスキーマから設定・モデル生成

# コード品質チェック
pnpm lint                  # Ruffによるリンティング
pnpm check-types          # basedpyrightによる型チェック
```

### turboコマンドでの実行例（--filterオプション使用）
```bash
# 特定パッケージでの開発サーバー起動
turbo dev --filter @repo/python-api

# ビルドとコード生成
turbo build --filter @repo/python-api

# リンティングと型チェック
turbo check --filter @repo/python-api

# 依存関係のインストール
turbo install-python --filter @repo/python-api
```

### 開発時に必要な手順
1. Python環境のセットアップ: `uv sync`
2. 環境変数の生成: プロジェクトルートで `turbo gen-env`
3. Zodスキーマからの設定生成: `turbo gen --filter @repo/python-api`
4. 開発サーバー起動: `turbo dev --filter @repo/python-api`

## 5. テスト

### テストファイルの場所と構成
- `tests/` ディレクトリ内にテストファイルを配置
- 現在はテストファイルが未実装状態
- pytest設定により非同期テストにも対応

### テスト対象の説明
- **ハンドラー関数**: `search`関数などのビジネスロジック
- **API エンドポイント**: `/health`、RPC エンドポイントの動作
- **設定管理**: Pydantic Settingsの環境変数読み込み

### テスト方針・モック化の考え方
- **単体テスト**: ハンドラー関数の個別テスト
- **モック化対象**: 
  - AWS サービス（boto3）へのアクセス
  - 外部API呼び出し
  - ファイルシステムアクセス

### テストから除外するもの
- **自動生成コード**: `python_api/generated/` 以下のファイル
  - 理由: Zodスキーマから機械的に生成されるため、生成ロジック自体のテストで十分
- **設定ファイル**: `config-schema.ts`
  - 理由: Zodスキーマの妥当性は他パッケージで検証済み

### テスト設定
```toml
[tool.pytest.ini_options]
testpaths = ["tests"]
asyncio_mode = "auto"      # 非同期テストの自動検出
pythonpath = ["."]         # インポートパスの設定
```
