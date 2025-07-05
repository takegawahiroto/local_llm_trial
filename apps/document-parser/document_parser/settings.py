from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    AWS_CLAUDE_MODEL_SONNET: str
    AWS_CLAUDE_REGION: str

    INTERNAL_API_BASE_URL: str

    S3_ENDPOINT_URL: str | None = None

    PDF_S3_PATH: str
    OUTPUT_S3_PATH: str
    DOCUMENT_ID: str
