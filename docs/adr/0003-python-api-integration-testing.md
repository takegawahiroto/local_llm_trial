# Python API結合テスト戦略とLocalStack S3統合

## 決定事項の概要

Python APIにおいてLocalStackを使用したS3結合テストの実装戦略を決定し、単体テストを除外して結合テストのみに集中する。

## 背景・課題

### 現状の問題点
- Python API (`python/api`) にテスト基盤が皆無（テストディレクトリ、pytest設定、依存関係なし）
- S3機能（`S3SessionDataService`、`load_document_upload_result`）のテストが不可能
- LocalStack設定にS3サービスが未設定（DynamoDBのみ）
- 実装済みのS3機能の品質保証ができない状況

### 解決すべき課題
- S3依存機能の動作確認が手動実行のみ
- リグレッション検出機能の不足
- デプロイ前の品質チェック体制の不備
- CI/CDパイプラインでのテスト実行が不可能

## 決定内容

### テスト戦略
- **結合テストのみ実装**: 単体テスト（moto使用）は除外し、LocalStackとの結合テストに特化
- **LocalStack S3統合**: 実際のS3サービスと同等の環境でテスト実行
- **FastAPI TestClient統合**: APIエンドポイントとS3機能の一気通貫テスト

### 対象範囲
**高優先度（Phase 1）**:
- `S3SessionDataService`のセッションデータ保存・読み込み機能
- `load_document_upload_result`のS3 URI読み込み機能

**中優先度（Phase 2）**:
- Chat API エンドポイント（`/chat/{session_id}/*`）のS3依存処理
- Select Page API エンドポイント（`/select_page/{session_id}`）のS3依存処理

## 詳細実装計画

### 1. LocalStack環境拡張
```yaml
# scripts/docker-compose.localstack.yml に追加
services:
  localstack:
    environment:
      - SERVICES=dynamodb,s3  # S3サービス追加
    ports:
      - "4566:4566"           # 既存ポート維持
```

### 2. テスト依存関係追加
```toml
# python/api/pyproject.toml [tool.pytest] セクション追加
[tool.pytest.ini_options]
testpaths = ["tests"]
asyncio_mode = "auto"

# 新規依存関係
[project.optional-dependencies]
test = [
    "pytest>=8.0.0",
    "pytest-asyncio>=0.24.0", 
    "httpx>=0.28.1",           # TestClient用
    "boto3>=1.35.0",           # S3クライアント
]
```

### 3. テストディレクトリ構造
```
python/api/tests/
├── conftest.py              # pytest設定、LocalStack接続
├── integration/
│   ├── test_s3_session_service.py    # S3SessionDataService結合テスト
│   ├── test_document_loader.py       # load_document_upload_result結合テスト
│   └── test_api_endpoints.py         # FastAPI + S3結合テスト
└── fixtures/
    ├── sample_session_data.json
    └── sample_document_result.json
```

### 4. テスト実装詳細

#### conftest.py設計
- LocalStack S3接続セットアップ
- テスト用S3バケット作成・削除
- FastAPI TestClientの共通設定
- 環境変数の上書き設定

#### 結合テストパターン
1. **S3SessionDataService**: 実際のS3操作での保存・読み込み検証
2. **Document Loader**: S3 URIからのJSONファイル読み込み検証  
3. **API Endpoints**: HTTPリクエスト → S3操作 → レスポンス検証

### 5. CI/CD統合
```bash
# テスト実行コマンド
cd python/api
./scripts/ensure-localstack.sh  # LocalStack起動
pytest tests/integration/       # 結合テスト実行
```

## 影響・リスク

### 正の影響
- **品質向上**: S3機能の動作保証
- **リグレッション防止**: 自動テストによる早期発見
- **開発効率**: 手動テスト工数削減
- **CI/CD準備**: 自動化パイプライン対応

### リスク・制約
- **LocalStack依存**: LocalStackとAWS S3の動作差異リスク
- **テスト実行時間**: 結合テストのため単体テストより実行時間長
- **環境複雑化**: LocalStack設定・管理の複雑性

### トレードオフ
- **単体テスト除外**: 高速テスト実行を犠牲にして実環境近似性を優先
- **結合テスト特化**: テスト粒度の粗さと実装コストのバランス

## ステータス

**提案中** → **承認済み**（実装開始）

## 関連ADR

- [0002-python-api-s3-support.md](./0002-python-api-s3-support.md): S3機能実装の基盤
- 既存のLocalStack DynamoDB設定との共存

## 実装チェックリスト

- [ ] LocalStack docker-compose.yml設定更新
- [ ] python/api/pyproject.toml依存関係追加  
- [ ] テストディレクトリ構造作成
- [ ] conftest.py実装
- [ ] S3SessionDataService結合テスト実装
- [ ] load_document_upload_result結合テスト実装
- [ ] FastAPI結合テスト実装
- [ ] CI/CD統合確認