from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    AWS_CLAUDE_MODEL_SONNET: str
    AWS_CLAUDE_REGION: str
