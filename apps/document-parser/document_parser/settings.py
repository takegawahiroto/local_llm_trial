from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    AWS_BEDROCK_REGION: str
    AWS_BEDROCK_MODEL_ID_SONNET: str
    INTERNAL_API_BASE_URL: str
    ARGS_PDF_S3_PATH: str
    ARGS_OUTPUT_S3_PATH: str
    ARGS_DOCUMENT_ID: str
    S3_ENDPOINT_URL: str | None = None
