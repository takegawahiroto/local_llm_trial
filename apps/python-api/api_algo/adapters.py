import json
import boto3
import os
import logging
from urllib.parse import urlparse
from typing import Optional

from openai import AzureOpenAI
from anthropic import AnthropicBedrock

from .settings import Settings, load_from_env, load_from_ssm
from .internal_api_client import (
    InternalAPIHttpClient,
    Status1,
    UpdateSessionStatusInput,
)

from knowledge_transfer import (
    LLMServiceAdapter,
    GUIDialoguePlannerImpl,
    DocumentUploadResult,
    DialogueRunner,
)
from knowledge_transfer.services.session import SessionDataService, UserInfo

logging.basicConfig(
    level=logging.INFO,
)

log = logging.getLogger(__name__)

# 環境変数チェック
IS_TEST_MODE = (
    os.getenv("ENVIRONMENT") == "test" or os.getenv("ENVIRONMENT") == "generate"
)

if IS_TEST_MODE:
    from unittest.mock import Mock

    DialogueRunner = Mock()
    DialogueRunner.return_value.init_session.return_value = None
    DialogueRunner.return_value.is_chat_ready.return_value = True
    DialogueRunner.return_value.chat_completion.return_value = Mock(
        response="モックレスポンス",
        display_text="モック表示テキスト",
        is_finished=False,
    )
    DialogueRunner.return_value.get_page_numbers_to_display.return_value = [1, 2, 3]
    DialogueRunner.return_value.get_result_as_csv_string.return_value = (
        "page,question,answer\n1,テスト質問,テスト回答"
    )
    DialogueRunner.return_value.run_background_tasks.return_value = None


def load_settings():
    if IS_TEST_MODE or os.getenv("ENVIRONMENT") == "generate":
        return Settings(
            azure_openai_api_key="test-api-key",
            azure_openai_api_version="2024-10-01",
            azure_openai_endpoint="https://test.endpoint",
            azure_openai_model_gpt4o="gpt-4o",
            azure_openai_model_gpt4o_mini="gpt-4o-mini",
            azure_openai_model_gpt41="gpt-4-1",
            aws_bedrock_region="us-west-2",
            aws_bedrock_model_id="anthropic.claude-2",
            session_s3_bucket="test-session-bucket",
            internal_api_base_url="http://localhost:8000",
        )
    elif os.getenv("ENVIRONMENT") == "development":
        return load_from_env("PYTHON_API_CONFIG")
    else:
        return load_from_ssm(os.getenv("SSM_PARAMETER_NAME", "not-set"))


settings = load_settings()
log.info(f"Loaded settings: {settings.model_dump()}")

openai_adapter = LLMServiceAdapter(
    client=AzureOpenAI(
        api_key=settings.azure_openai_api_key,
        api_version=settings.azure_openai_api_version,
        azure_endpoint=settings.azure_openai_endpoint,
    )
)

anthropic_adapter = LLMServiceAdapter(
    client=AnthropicBedrock(aws_region=settings.aws_bedrock_region, timeout=120.0),
)

dialogue_planner = GUIDialoguePlannerImpl(
    llm_service=anthropic_adapter,
    model_name=settings.aws_bedrock_model_id,
)


class S3SessionDataService(SessionDataService):
    def __init__(
        self,
        user_info: UserInfo,
        bucket: str,
        session_id: str,
        s3_endpoint_url: Optional[str] = None,
    ):
        self.session_id = session_id
        self.bucket = bucket
        self.s3 = boto3.client(
            "s3",
            endpoint_url=s3_endpoint_url,
            region_name=getattr(settings, "AWS_REGION", "ap-northeast-1"),
        )
        self.user_info = user_info

    def _to_s3_key(self, key: str):
        return f"ph2/session_id={self.session_id}/{key}"

    def save(self, key: str, value: str):
        self.s3.put_object(Bucket=self.bucket, Key=self._to_s3_key(key), Body=value)

    def get(self, key: str) -> Optional[str]:
        try:
            res = self.s3.get_object(Bucket=self.bucket, Key=self._to_s3_key(key))
            return res["Body"].read().decode("utf-8")
        except self.s3.exceptions.NoSuchKey:
            return None

    def save_user_info(self, user_info: UserInfo):
        raise NotImplementedError("Method not implemented in S3SessionDataService")

    def get_user_info(self) -> Optional[UserInfo]:
        return self.user_info


def create_session_data_service(
    session_id: str,
    user_name: str,
    user_department: str,
):
    """
    Create a session data service instance for the given session ID and user information.
    """
    return S3SessionDataService(
        user_info=UserInfo(name=user_name, department=user_department),
        bucket=settings.session_s3_bucket,
        session_id=session_id,
        s3_endpoint_url=settings.s3_endpoint_url,
    )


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
    if IS_TEST_MODE:
        # テスト用のモックDocumentUploadResultを作成
        mock_result = Mock()
        mock_result.get_page_numbers.return_value = [1, 2, 3, 4, 5]
        mock_result.get_page_content.return_value = "モックページコンテンツ"
        mock_result.get_page_image_path.return_value = "/mock/path/image.png"
        mock_result.document_reader_result = Mock()
        mock_result.dialogue_plan = Mock()
        return mock_result

    if path.startswith("s3://"):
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
    if parsed.scheme != "s3":
        raise ValueError(f"Invalid S3 URI: {s3_uri}")

    bucket = parsed.netloc
    key = parsed.path.lstrip("/")

    if not bucket or not key:
        raise ValueError(f"Invalid S3 URI format: {s3_uri}")

    # S3クライアント作成（設定統一）
    s3_client = boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        region_name=getattr(settings, "AWS_REGION", "ap-northeast-1"),
    )

    # S3からファイル取得
    try:
        response = s3_client.get_object(Bucket=bucket, Key=key)
        json_content = response["Body"].read()

        # JSONパース
        try:
            data = json.loads(json_content.decode("utf-8"))
        except json.JSONDecodeError as e:
            raise ValueError(f"Invalid JSON in S3 object {s3_uri}: {e}")

        # DocumentUploadResult作成
        return DocumentUploadResult(**data)

    except Exception as e:
        # S3関連のエラーをチェック
        if (
            hasattr(e, "response")
            and e.response.get("Error", {}).get("Code") == "NoSuchKey"  # type: ignore
        ):
            raise FileNotFoundError(f"S3 object not found: {s3_uri}")
        raise


def request_update_chat_session_status(session_id: str, status: Status1) -> None:
    client = InternalAPIHttpClient(settings.internal_api_base_url + "/internal-api")
    client.update_session_status(
        UpdateSessionStatusInput(sessionId=session_id, status=status)
    )
