# Python API S3 URI対応実装計画書

## 概要

Python APIの`document_output_path`パラメータでS3 URIが渡される場合に対応するため、API内でS3からのファイル読み込み機能を実装する。

## 現状の問題

1. **S3 URI未対応**: `DocumentUploadResult.from_json_file()`がローカルファイルのみ対応
2. **3rd partyモジュール制約**: ext-algoモジュールは変更不可
3. **互換性維持**: 既存のローカルファイル処理は継続サポート必要

## 解決方針

### 基本戦略
- **Wrapper関数による透明な対応**: Python API内でS3/ローカル判定を実装
- **既存インターフェース維持**: ext-algoモジュールの変更不要
- **後方互換性**: ローカルファイルパスも継続サポート

## アーキテクチャ設計

### 1. S3対応Wrapper関数

#### 実装場所
- **ファイル**: `python/api/api_algo/adapters.py`
- **関数名**: `load_document_upload_result()`

```python
import boto3
import json
import tempfile
from urllib.parse import urlparse
from knowledge_transfer import DocumentUploadResult

def load_document_upload_result(path: str) -> DocumentUploadResult:
    """
    S3 URI/ローカルパス両対応のDocumentUploadResult読み込み
    
    Args:
        path: ローカルファイルパス または S3 URI (s3://bucket/key)
    
    Returns:
        DocumentUploadResult: 読み込み結果
    
    Raises:
        ValueError: 無効なS3 URI
        FileNotFoundError: ファイル/オブジェクトが存在しない
        boto3.exceptions.*: S3アクセスエラー
    """
    if path.startswith('s3://'):
        return _load_from_s3(path)
    else:
        return DocumentUploadResult.from_json_file(path)

def _load_from_s3(s3_uri: str) -> DocumentUploadResult:
    """
    S3からJSONファイルを読み込みDocumentUploadResultを作成
    
    Args:
        s3_uri: S3 URI (s3://bucket/key)
    
    Returns:
        DocumentUploadResult: 読み込み結果
    """
    # S3 URI解析
    parsed = urlparse(s3_uri)
    if parsed.scheme != 's3':
        raise ValueError(f"Invalid S3 URI: {s3_uri}")
    
    bucket = parsed.netloc
    key = parsed.path.lstrip('/')
    
    if not bucket or not key:
        raise ValueError(f"Invalid S3 URI format: {s3_uri}")
    
    # S3クライアント作成（既存のS3SessionDataServiceと統一）
    s3_client = boto3.client('s3')
    
    # S3からファイル取得
    try:
        response = s3_client.get_object(Bucket=bucket, Key=key)
        json_content = response['Body'].read()
        
        # JSONパース
        data = json.loads(json_content.decode('utf-8'))
        
        # DocumentUploadResult作成
        return DocumentUploadResult(**data)
        
    except s3_client.exceptions.NoSuchKey:
        raise FileNotFoundError(f"S3 object not found: {s3_uri}")
    except json.JSONDecodeError as e:
        raise ValueError(f"Invalid JSON in S3 object {s3_uri}: {e}")
```

### 2. Router修正

#### 既存の`from_json_file`呼び出しを置換

```python
# router_chat.py内の修正箇所

# Before
upload_result = DocumentUploadResult.from_json_file(req.document_output_path)

# After  
upload_result = load_document_upload_result(req.document_output_path)
```

#### 修正対象箇所
1. `/prepare`エンドポイント (Line 45)
2. `/document`エンドポイント (Line 83)

### 3. エラーハンドリング

#### カスタム例外定義
```python
# api_algo/exceptions.py (新規作成)
class DocumentLoadError(Exception):
    """ドキュメント読み込みエラー"""
    pass

class S3AccessError(DocumentLoadError):
    """S3アクセスエラー"""
    pass

class InvalidS3UriError(DocumentLoadError):
    """無効なS3 URI"""
    pass
```

#### エラーレスポンス統一
```python
# router_chat.py内でのエラーハンドリング例
from fastapi import HTTPException

try:
    upload_result = load_document_upload_result(req.document_output_path)
except FileNotFoundError:
    raise HTTPException(status_code=404, detail="Document not found")
except ValueError as e:
    raise HTTPException(status_code=400, detail=f"Invalid document path: {e}")
except Exception as e:
    raise HTTPException(status_code=500, detail=f"Document load error: {e}")
```

## 実装詳細

### S3設定管理

#### 環境変数対応
```python
# settings.py拡張
import os

# S3設定
S3_ENDPOINT_URL = os.getenv('S3_ENDPOINT_URL')  # LocalStack等のテスト用
AWS_REGION = os.getenv('AWS_REGION', 'ap-northeast-1')
```

#### S3クライアント設定統一
```python
def create_s3_client():
    """S3クライアント作成（設定統一）"""
    return boto3.client(
        's3',
        endpoint_url=S3_ENDPOINT_URL,
        region_name=AWS_REGION
    )
```

### パフォーマンス考慮

#### キャッシュ機能（今後の拡張）
```python
from functools import lru_cache

@lru_cache(maxsize=128)
def load_document_upload_result_cached(path: str) -> DocumentUploadResult:
    """キャッシュ付きドキュメント読み込み（将来実装）"""
    return load_document_upload_result(path)
```

#### 非同期対応（今後の拡張）
```python
import asyncio
import aioboto3

async def load_document_upload_result_async(path: str) -> DocumentUploadResult:
    """非同期版ドキュメント読み込み（将来実装）"""
    if path.startswith('s3://'):
        return await _load_from_s3_async(path)
    else:
        return DocumentUploadResult.from_json_file(path)
```

## セキュリティ考慮

### S3アクセス権限
- **IAMロール**: EC2/ECS等のIAMロールでS3アクセス権限付与
- **最小権限**: 必要最小限のS3 GetObject権限のみ

### 入力検証
- **S3 URI形式**: 正規表現による厳密な検証
- **パストラバーサル対策**: S3キー内の不正パス検証
- **ファイルサイズ制限**: 大容量JSONファイル読み込み制限

```python
import re

def validate_s3_uri(s3_uri: str) -> bool:
    """S3 URI形式検証"""
    pattern = r'^s3://[a-z0-9][a-z0-9.-]*[a-z0-9]/[^/]+.*$'
    return bool(re.match(pattern, s3_uri))

def validate_json_size(content_bytes: bytes, max_size: int = 100 * 1024 * 1024) -> bool:
    """JSONファイルサイズ検証（デフォルト100MB制限）"""
    return len(content_bytes) <= max_size
```

## テスト方針

### 単体テスト
```python
# test_adapters.py
import pytest
from unittest.mock import patch, MagicMock

class TestLoadDocumentUploadResult:
    def test_local_file_path(self):
        """ローカルファイルパス処理テスト"""
        with patch('knowledge_transfer.DocumentUploadResult.from_json_file') as mock:
            load_document_upload_result('/local/path/file.json')
            mock.assert_called_once_with('/local/path/file.json')
    
    def test_s3_uri_success(self):
        """S3 URI正常系テスト"""
        with patch('boto3.client') as mock_client:
            mock_s3 = MagicMock()
            mock_client.return_value = mock_s3
            mock_s3.get_object.return_value = {
                'Body': MagicMock(read=lambda: b'{"test": "data"}')
            }
            
            result = load_document_upload_result('s3://bucket/key.json')
            assert result is not None
    
    def test_invalid_s3_uri(self):
        """無効なS3 URI異常系テスト"""
        with pytest.raises(ValueError):
            load_document_upload_result('s3://invalid')
    
    def test_s3_not_found(self):
        """S3オブジェクト未存在異常系テスト"""
        with patch('boto3.client') as mock_client:
            mock_s3 = MagicMock()
            mock_client.return_value = mock_s3
            mock_s3.get_object.side_effect = mock_s3.exceptions.NoSuchKey({}, 'NoSuchKey')
            
            with pytest.raises(FileNotFoundError):
                load_document_upload_result('s3://bucket/notfound.json')
```

### 統合テスト
- **LocalStack**: S3互換サービスでの結合テスト
- **実S3**: 本物のS3サービスとの連携テスト

## 実装ファイル一覧

### 新規作成
- `python/api/api_algo/exceptions.py`: カスタム例外定義

### 修正対象
- `python/api/api_algo/adapters.py`: S3対応wrapper関数追加
- `python/api/api_algo/router_chat.py`: `from_json_file`呼び出し置換
- `python/api/api_algo/settings.py`: S3設定追加

### テストファイル
- `python/api/tests/test_adapters.py`: adapters.pyのテスト
- `python/api/tests/test_router_chat.py`: S3対応のエンドポイントテスト

## 実装順序

1. **カスタム例外定義**: `exceptions.py`作成
2. **Wrapper関数実装**: `adapters.py`にS3対応関数追加
3. **Router修正**: `router_chat.py`の呼び出し置換
4. **設定追加**: `settings.py`のS3設定追加
5. **単体テスト作成**: テストコード実装
6. **統合テスト**: LocalStack/実S3での動作確認

## 運用考慮事項

### ログ出力
```python
import logging

logger = logging.getLogger(__name__)

def load_document_upload_result(path: str) -> DocumentUploadResult:
    logger.info(f"Loading document from: {path}")
    try:
        if path.startswith('s3://'):
            logger.info(f"Using S3 loader for: {path}")
            return _load_from_s3(path)
        else:
            logger.info(f"Using local file loader for: {path}")
            return DocumentUploadResult.from_json_file(path)
    except Exception as e:
        logger.error(f"Failed to load document from {path}: {e}")
        raise
```

### メトリクス
- S3アクセス成功/失敗回数
- ファイル読み込み処理時間
- エラー発生率

## 改善効果

### 機能向上
- **S3 URI対応**: クラウドストレージからの直接読み込み
- **統一インターフェース**: ローカル/S3を透明に処理
- **エラーハンドリング**: 適切なエラーレスポンス

### 保守性向上
- **責任分離**: S3処理ロジックの局所化
- **テスタビリティ**: モック可能な設計
- **拡張性**: 将来の他ストレージ対応基盤