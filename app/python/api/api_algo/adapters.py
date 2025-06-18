import os
import boto3
from openai import AzureOpenAI
from anthropic import AnthropicBedrock

from knowledge_transfer import (
    LLMServiceAdapter,
    GUIDialoguePlannerImpl,
)

from knowledge_transfer.services.session import SessionDataService, UserInfo

from .settings import Settings

# OpenAPI出力等に使うダミー設定
if os.getenv("DANGEROUSLY_USE_DUMMY_ENV", "0") == "1":
    settings = Settings(
        AWS_BEDROCK_MODEL_ID="anthropic.claude-2",
        AWS_BEDROCK_REGION="us-west-2",
        AZURE_OPENAI_API_KEY="dummy_key",
        AZURE_OPENAI_API_VERSION="2023-05-15",
        AZURE_OPENAI_ENDPOINT="https://dummy.openai.azure.com/",
        SESSION_S3_BUCKET="dummy-bucket",
        AZURE_OPENAI_DEPLOYMENT_FAST_NAME="fast-deployment",
        AZURE_OPENAI_DEPLOYMENT_NAME="deployment-name",
    )
else:
    settings = Settings()  # type: ignore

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
        self.s3 = boto3.client("s3", endpoint_url=s3_endpoint_url)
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
