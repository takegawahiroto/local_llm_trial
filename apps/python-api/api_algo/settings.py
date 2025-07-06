from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    AZURE_OPENAI_API_KEY: str
    AZURE_OPENAI_API_VERSION: str
    AZURE_OPENAI_ENDPOINT: str
    AZURE_OPENAI_MODEL_GPT4O: str
    AZURE_OPENAI_MODEL_GPT4O_MINI: str
    AZURE_OPENAI_MODEL_GPT41: str
    AWS_BEDROCK_REGION: str
    AWS_BEDROCK_MODEL_ID: str
    SESSION_S3_BUCKET: str
    INTERNAL_API_BASE_URL: str
    S3_ENDPOINT_URL: str | None = None
