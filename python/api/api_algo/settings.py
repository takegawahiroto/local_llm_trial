import os
from pydantic_settings import BaseSettings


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

    INTERNAL_API_URL_BASE: str

    # for local development, you can set this to None
    S3_ENDPOINT_URL: str | None = None


def dummy_settings() -> Settings:
    return Settings(
        AZURE_OPENAI_API_KEY="",
        AZURE_OPENAI_API_VERSION="2023-05-15",
        AZURE_OPENAI_ENDPOINT="https://your-endpoint.openai.azure.com/",
        AZURE_OPENAI_MODEL_GPT4O="gpt-4o",
        AZURE_OPENAI_MODEL_GPT4O_MINI="gpt-4o-mini",
        AZURE_OPENAI_MODEL_GPT41="gpt-4.1",
        AWS_BEDROCK_REGION="us-west-2",
        AWS_BEDROCK_MODEL_ID="amazon.titan-text-express-v1",
        SESSION_S3_BUCKET="your-session-bucket",
        S3_ENDPOINT_URL=None,
    )


def load() -> Settings:
    # OpenAPI出力等に使うダミー設定
    environment = os.getenv("ENVIRONMENT", "production")
    if environment == "dummy":
        settings = dummy_settings()
    elif environment == "dev":
        settings = Settings(_env_file=(".env.development", ".env.local"))  # type: ignore
        for key, value in settings.model_dump().items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = str(value)
    else:
        settings = Settings()  # type: ignore
    return settings
