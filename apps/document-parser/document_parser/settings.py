from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    AWS_BEDROCK_REGION: str
    AWS_BEDROCK_MODEL_ID_SONNET: str
    INTERNAL_API_BASE_URL: str
    S3_ENDPOINT_URL: str | None = None
