import pytest
from unittest.mock import Mock, patch
from api_algo.adapters import load_document_upload_result
from knowledge_transfer import DocumentUploadResult


class TestDocumentLoaderMock:
    """load_document_upload_result関数のモックテスト"""
    
    @patch('api_algo.adapters.DocumentUploadResult.from_json_file')
    def test_load_from_local_file(self, mock_from_json):
        """ローカルファイルからの読み込みテスト"""
        # モック設定
        mock_result = Mock(spec=DocumentUploadResult)
        mock_result.document_reader_result = Mock()
        mock_result.dialogue_plan = Mock()
        mock_from_json.return_value = mock_result
        
        # テスト実行
        result = load_document_upload_result("/local/path/document.json")
        
        # 確認
        assert result == mock_result
        mock_from_json.assert_called_once_with("/local/path/document.json")
    
    @patch('api_algo.adapters._load_from_s3')
    def test_load_from_s3_uri(self, mock_load_s3):
        """S3 URIからの読み込みテスト"""
        # モック設定
        mock_result = Mock(spec=DocumentUploadResult)
        mock_load_s3.return_value = mock_result
        
        # テスト実行
        result = load_document_upload_result("s3://test-bucket/path/document.json")
        
        # 確認
        assert result == mock_result
        mock_load_s3.assert_called_once_with("s3://test-bucket/path/document.json")
    
    @patch('api_algo.adapters.boto3.client')
    @patch('api_algo.adapters.json.loads')
    def test_load_from_s3_internal_function(self, mock_json_loads, mock_boto_client, test_env):
        """_load_from_s3関数の内部テスト"""
        # モック設定
        mock_s3_client = Mock()
        mock_boto_client.return_value = mock_s3_client
        
        # S3レスポンスのモック
        mock_response_body = Mock()
        mock_response_body.read.return_value = b'{"test": "data"}'
        mock_s3_response = {'Body': mock_response_body}
        mock_s3_client.get_object.return_value = mock_s3_response
        
        # JSONパースのモック
        mock_parsed_data = {
            "document_reader_result": {"pages": []},
            "dialogue_plan": {"questions": []}
        }
        mock_json_loads.return_value = mock_parsed_data
        
        # DocumentUploadResultのモック
        with patch('api_algo.adapters.DocumentUploadResult') as mock_doc_result_class:
            mock_doc_instance = Mock()
            mock_doc_result_class.return_value = mock_doc_instance
            
            # テスト実行
            from api_algo.adapters import _load_from_s3
            result = _load_from_s3("s3://test-bucket/path/document.json")
            
            # 確認
            assert result == mock_doc_instance
            mock_s3_client.get_object.assert_called_once_with(
                Bucket="test-bucket", 
                Key="path/document.json"
            )
            mock_json_loads.assert_called_once_with('{"test": "data"}')
            mock_doc_result_class.assert_called_once_with(**mock_parsed_data)
    
    def test_invalid_s3_uri_validation(self):
        """無効なS3 URI検証のテスト"""
        from api_algo.adapters import _load_from_s3
        
        # 無効なスキーム
        with pytest.raises(ValueError, match="Invalid S3 URI"):
            _load_from_s3("http://bucket/key")
        
        # バケット名なし
        with pytest.raises(ValueError, match="Invalid S3 URI format"):
            _load_from_s3("s3:///key")
        
        # キーなし  
        with pytest.raises(ValueError, match="Invalid S3 URI format"):
            _load_from_s3("s3://bucket/")
        
        # 完全に無効
        with pytest.raises(ValueError, match="Invalid S3 URI"):
            _load_from_s3("invalid-uri")
    
    @patch('api_algo.adapters.boto3.client')
    def test_s3_no_such_key_error(self, mock_boto_client, test_env):
        """S3オブジェクトが存在しない場合のエラーハンドリング"""
        # モック設定
        mock_s3_client = Mock()
        mock_boto_client.return_value = mock_s3_client
        
        # NoSuchKeyエラーを発生させる
        from botocore.exceptions import ClientError
        error_response = {
            'Error': {
                'Code': 'NoSuchKey',
                'Message': 'The specified key does not exist.'
            }
        }
        mock_s3_client.get_object.side_effect = ClientError(error_response, 'GetObject')
        mock_s3_client.exceptions.NoSuchKey = ClientError
        
        # テスト実行と確認
        from api_algo.adapters import _load_from_s3
        with pytest.raises(FileNotFoundError, match="S3 object not found"):
            _load_from_s3("s3://test-bucket/nonexistent.json")
    
    @patch('api_algo.adapters.boto3.client')
    @patch('api_algo.adapters.json.loads')
    def test_invalid_json_error(self, mock_json_loads, mock_boto_client, test_env):
        """無効なJSONデータのエラーハンドリング"""
        # モック設定
        mock_s3_client = Mock()
        mock_boto_client.return_value = mock_s3_client
        
        # S3レスポンスのモック
        mock_response_body = Mock()
        mock_response_body.read.return_value = b'invalid json content'
        mock_s3_response = {'Body': mock_response_body}
        mock_s3_client.get_object.return_value = mock_s3_response
        
        # JSONDecodeErrorを発生させる
        import json
        mock_json_loads.side_effect = json.JSONDecodeError("Invalid JSON", "invalid json content", 0)
        
        # テスト実行と確認
        from api_algo.adapters import _load_from_s3
        with pytest.raises(ValueError, match="Invalid JSON in S3 object"):
            _load_from_s3("s3://test-bucket/invalid.json")
    
    @patch('api_algo.adapters.settings')
    @patch('api_algo.adapters.boto3.client')
    def test_s3_client_configuration(self, mock_boto_client, mock_settings, test_env):
        """S3クライアントの設定確認"""
        # モック設定
        mock_settings.S3_ENDPOINT_URL = "http://localhost:4566"
        mock_settings.AWS_REGION = "us-west-2"
        
        mock_s3_client = Mock()
        mock_boto_client.return_value = mock_s3_client
        
        # S3レスポンスのモック（最小限）
        mock_response_body = Mock()
        mock_response_body.read.return_value = b'{"document_reader_result": {"pages": []}, "dialogue_plan": {"questions": []}}'
        mock_s3_response = {'Body': mock_response_body}
        mock_s3_client.get_object.return_value = mock_s3_response
        
        # DocumentUploadResultのモック
        with patch('api_algo.adapters.DocumentUploadResult') as mock_doc_result_class:
            mock_doc_instance = Mock()
            mock_doc_result_class.return_value = mock_doc_instance
            
            # テスト実行
            from api_algo.adapters import _load_from_s3
            _load_from_s3("s3://config-test-bucket/document.json")
            
            # S3クライアント作成時の設定確認
            mock_boto_client.assert_called_once_with(
                's3',
                endpoint_url="http://localhost:4566",
                region_name="us-west-2"
            )