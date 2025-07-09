import os
from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    azure_openai_api_key: str = Field(default_factory=lambda: os.environ['AZURE_OPENAI_API_KEY'])
    azure_openai_api_version: str
    azure_openai_endpoint: str
    azure_openai_model_gpt4o: str
    azure_openai_model_gpt4o_mini: str
    azure_openai_model_gpt41: str
    aws_bedrock_region: str
    aws_bedrock_model_id: str
    session_s3_bucket: str
    internal_api_base_url: str
    s3_endpoint_url: str | None = None


def load_from_env(var_name: str) -> Settings:
    import os

    return Settings.model_validate_json(os.environ[var_name])


def load_from_ssm(parameter_name: str, endpoint: str | None = None) -> Settings:
    import boto3

    ssm = boto3.client('ssm', endpoint_url=endpoint)
    response = ssm.get_parameter(Name=parameter_name, WithDecryption=True)
    if 'Parameter' not in response or 'Value' not in response['Parameter']:
        raise ValueError(f"Parameter {parameter_name} not found or has no value.")
    return Settings.model_validate_json(response['Parameter']['Value'])
