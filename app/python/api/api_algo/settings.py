from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    AZURE_OPENAI_API_KEY: str
    AZURE_OPENAI_API_VERSION: str
    AZURE_OPENAI_ENDPOINT: str
    AZURE_OPENAI_DEPLOYMENT_NAME: str
    AZURE_OPENAI_DEPLOYMENT_FAST_NAME: str

    AWS_BEDROCK_REGION: str
    AWS_BEDROCK_MODEL_ID: str

    SESSION_S3_BUCKET: str

    # for local development, you can set this to None
    S3_ENDPOINT_URL: str | None = None
