import os
import pytest
import boto3
from fastapi.testclient import TestClient
from botocore.exceptions import ClientError

# テスト実行前にダミー環境変数を設定
os.environ["DANGEROUSLY_USE_DUMMY_ENV"] = "1"


@pytest.fixture(scope="session")
def localstack_s3_client():
    """LocalStack S3クライアントを提供"""
    return boto3.client(
        "s3",
        endpoint_url="http://localhost:4566",
        aws_access_key_id="test",
        aws_secret_access_key="test",
        region_name="ap-northeast-1"
    )


@pytest.fixture(scope="session")
def test_bucket(localstack_s3_client):
    """テスト用S3バケット作成・削除"""
    bucket_name = "test-session-bucket"
    
    # バケット作成
    try:
        localstack_s3_client.create_bucket(
            Bucket=bucket_name,
            CreateBucketConfiguration={'LocationConstraint': 'ap-northeast-1'}
        )
    except ClientError as e:
        if e.response['Error']['Code'] != 'BucketAlreadyOwnedByYou':
            raise
    
    yield bucket_name
    
    # テスト後クリーンアップ
    try:
        # バケット内のオブジェクトを全削除
        response = localstack_s3_client.list_objects_v2(Bucket=bucket_name)
        if 'Contents' in response:
            objects = [{'Key': obj['Key']} for obj in response['Contents']]
            localstack_s3_client.delete_objects(
                Bucket=bucket_name,
                Delete={'Objects': objects}
            )
        
        # バケット削除
        localstack_s3_client.delete_bucket(Bucket=bucket_name)
    except ClientError:
        pass  # テスト環境なのでエラーは無視


@pytest.fixture
def test_env(test_bucket):
    """テスト用環境変数設定"""
    original_env = {}
    test_env_vars = {
        "DANGEROUSLY_USE_DUMMY_ENV": "1",
        "SESSION_S3_BUCKET": test_bucket,
        "S3_ENDPOINT_URL": "http://localhost:4566",
        "AWS_ACCESS_KEY_ID": "test",
        "AWS_SECRET_ACCESS_KEY": "test",
        "AWS_DEFAULT_REGION": "ap-northeast-1"
    }
    
    # 既存の環境変数を保存して上書き
    for key, value in test_env_vars.items():
        original_env[key] = os.environ.get(key)
        os.environ[key] = value
    
    yield test_env_vars
    
    # 環境変数を復元
    for key, original_value in original_env.items():
        if original_value is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = original_value


@pytest.fixture
def api_client(test_env):
    """FastAPI TestClientを提供"""
    from api_algo.app import app
    return TestClient(app)