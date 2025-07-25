
from pydantic_settings import BaseSettings 


class Settings(BaseSettings):
    S3_ENDPOINT_URL: str | None = None
    AZURE_OPENAI_API_KEY: str
