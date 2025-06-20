import os
from typing import Literal

from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from openai import AzureOpenAI

from knowledge_transfer.utils.llm import LLMServiceAdapter

load_dotenv()


def get_service(model: Literal["gpt-4o", "claude_35_sonnet"]) -> LLMServiceAdapter:
    if model == "claude_35_sonnet":
        client = AnthropicBedrock(
            aws_region=os.getenv("AWS_CLAUDE_REGION"),
            timeout=60.0,
        )
    else:  # gpt-4o
        client = AzureOpenAI(
            api_key=os.getenv("AZURE_OPENAI_API_KEY"),
            api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
            azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
        )
    return LLMServiceAdapter(client)
