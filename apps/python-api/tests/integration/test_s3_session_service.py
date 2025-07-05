import pytest
import json
from knowledge_transfer.services.session import UserInfo
from api_algo.adapters import S3SessionDataService


class TestS3SessionDataService:
    """S3SessionDataServiceの結合テスト"""
    
    def test_save_and_get_basic_data(self, localstack_s3_client, test_bucket, test_env):
        """基本的なデータ保存・取得テスト"""
        # セットアップ
        user_info = UserInfo(name="テストユーザー", department="開発部")
        service = S3SessionDataService(
            user_info=user_info,
            bucket=test_bucket,
            session_id="test-session-001",
            s3_endpoint_url="http://localhost:4566"
        )
        
        # テストデータ保存
        test_key = "test_data"
        test_value = "これはテストデータです"
        
        service.save(test_key, test_value)
        
        # 取得確認
        retrieved_value = service.get(test_key)
        assert retrieved_value == test_value
        
        # S3に実際に保存されているか確認
        expected_s3_key = f"ph2/session_id=test-session-001/{test_key}"
        response = localstack_s3_client.get_object(Bucket=test_bucket, Key=expected_s3_key)
        s3_content = response['Body'].read().decode('utf-8')
        assert s3_content == test_value
    
    def test_save_and_get_json_data(self, localstack_s3_client, test_bucket, test_env):
        """JSONデータの保存・取得テスト"""
        user_info = UserInfo(name="JSONテスター", department="QA")
        service = S3SessionDataService(
            user_info=user_info,
            bucket=test_bucket,
            session_id="test-session-json",
            s3_endpoint_url="http://localhost:4566"
        )
        
        # JSONテストデータ
        test_data = {
            "message": "Hello S3",
            "numbers": [1, 2, 3],
            "nested": {
                "key": "value",
                "flag": True
            }
        }
        test_json = json.dumps(test_data, ensure_ascii=False)
        
        service.save("json_data", test_json)
        
        # 取得・パース確認
        retrieved_json = service.get("json_data")
        assert retrieved_json is not None
        retrieved_data = json.loads(retrieved_json)
        assert retrieved_data == test_data
    
    def test_get_nonexistent_key(self, test_bucket, test_env):
        """存在しないキーの取得テスト"""
        user_info = UserInfo(name="テスター", department="テスト部")
        service = S3SessionDataService(
            user_info=user_info,
            bucket=test_bucket,
            session_id="test-session-404",
            s3_endpoint_url="http://localhost:4566"
        )
        
        # 存在しないキーの取得
        result = service.get("nonexistent_key")
        assert result is None
    
    def test_user_info_operations(self, test_bucket, test_env):
        """ユーザー情報操作テスト"""
        user_info = UserInfo(name="ユーザーテスター", department="人事部")
        service = S3SessionDataService(
            user_info=user_info,
            bucket=test_bucket,
            session_id="test-session-user",
            s3_endpoint_url="http://localhost:4566"
        )
        
        # ユーザー情報取得
        retrieved_user_info = service.get_user_info()
        assert retrieved_user_info is not None
        assert retrieved_user_info["name"] == "ユーザーテスター"
        assert retrieved_user_info["department"] == "人事部"
        
        # save_user_info は NotImplementedError
        with pytest.raises(NotImplementedError):
            service.save_user_info(user_info)
    
    def test_multiple_sessions_isolation(self, test_bucket, test_env):
        """複数セッション間の分離テスト"""
        user_info = UserInfo(name="マルチテスター", department="開発部")
        
        # 2つの異なるセッション
        service1 = S3SessionDataService(
            user_info=user_info,
            bucket=test_bucket,
            session_id="session-1",
            s3_endpoint_url="http://localhost:4566"
        )
        
        service2 = S3SessionDataService(
            user_info=user_info,
            bucket=test_bucket,
            session_id="session-2",
            s3_endpoint_url="http://localhost:4566"
        )
        
        # 同じキーに異なる値を保存
        service1.save("shared_key", "session1_value")
        service2.save("shared_key", "session2_value")
        
        # 各セッションで正しい値が取得できること
        assert service1.get("shared_key") == "session1_value"
        assert service2.get("shared_key") == "session2_value"
        
        # 互いのデータにアクセスできないこと
        assert service1.get("session2_only") is None
        service2.save("session2_only", "exclusive_data")
        assert service1.get("session2_only") is None
        assert service2.get("session2_only") == "exclusive_data"