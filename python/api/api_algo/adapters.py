import json
import boto3
from urllib.parse import urlparse
from typing import Literal

import requests
from openai import AzureOpenAI
from anthropic import AnthropicBedrock

from knowledge_transfer import (
    LLMServiceAdapter,
    GUIDialoguePlannerImpl,
    DocumentUploadResult,
)

from knowledge_transfer.services.session import SessionDataService, UserInfo

from .settings import load

settings = load()

openai_adapter = LLMServiceAdapter(
    client=AzureOpenAI(
        api_key=settings.AZURE_OPENAI_API_KEY,
        api_version=settings.AZURE_OPENAI_API_VERSION,
        azure_endpoint=settings.AZURE_OPENAI_ENDPOINT,
    )
)

anthropic_adapter = LLMServiceAdapter(
    client=AnthropicBedrock(aws_region=settings.AWS_BEDROCK_REGION, timeout=120.0),
)

dialogue_planner = GUIDialoguePlannerImpl(
    llm_service=anthropic_adapter,
    model_name=settings.AWS_BEDROCK_MODEL_ID,
)


class S3SessionDataService(SessionDataService):
    def __init__(
        self,
        user_info: UserInfo,
        bucket: str,
        session_id: str,
        s3_endpoint_url: str | None = None,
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

    def get(self, key: str) -> str | None:
        try:
            res = self.s3.get_object(Bucket=self.bucket, Key=self._to_s3_key(key))
            return res["Body"].read().decode("utf-8")
        except self.s3.exceptions.NoSuchKey:
            return None

    def save_user_info(self, user_info: UserInfo):
        raise NotImplementedError("Method not implemented in S3SessionDataService")

    def get_user_info(self) -> UserInfo | None:
        return self.user_info


def create_session_data_service(
    session_id: str,
    user_name: str,
    user_department: str,
) -> S3SessionDataService:
    """
    Create a session data service instance for the given session ID and user information.
    """
    return S3SessionDataService(
        user_info=UserInfo(name=user_name, department=user_department),
        bucket=settings.SESSION_S3_BUCKET,
        session_id=session_id,
        s3_endpoint_url=settings.S3_ENDPOINT_URL,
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
        endpoint_url=settings.S3_ENDPOINT_URL,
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


def request_update_chat_session_status(
    session_id: str, status: Literal["READY", "PROCESSING"]
) -> None:
    requests.post(
        f"{settings.INTERNAL_API_URL_BASE}/internal/update-session-status",
        json={
            "sessionId": session_id,
            "status": status,
        },
    )
