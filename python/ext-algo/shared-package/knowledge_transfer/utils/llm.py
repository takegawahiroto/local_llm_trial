"""LLM (Large Language Model) service wrapper for OpenAI and Anthropic.

This module provides a unified interface for Azure OpenAI (GPT-4) and Anthropic Claude via Amazon Bedrock.

Key Features:
- Unified interface for multiple LLM providers
- Text and image input support
- Parallel request processing with batching

Example usage:

    # Common parameters
    request_param = LLMRequestParam(
        system="You are a helpful assistant.",
        messages=[LLMMessage(role="user", content="Hello")]
    )

    # GPT-4
    gpt_client = AzureOpenAI(
        api_key="your_key",
        api_version="2024-02-15-preview",
        azure_endpoint="https://your_endpoint.openai.azure.com/"
    )
    gpt_service = LLMServiceAdapter(gpt_client)
    request_param.model = "gpt-4"
    response = gpt_service.request(request_param)

    # Claude via Bedrock
    claude_client = AnthropicBedrock(
        aws_region="us-east-1",
        timeout=60.0
    )
    claude_service = LLMServiceAdapter(claude_client)
    request_param.model = "anthropic.claude-3-sonnet-20240229-v1:0"
    response = claude_service.request(request_param)
"""

import base64
import json
import time
from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor
from mimetypes import guess_type
from pathlib import Path
from typing import Any, Callable, Literal

import yaml
from anthropic import AnthropicBedrock
from anthropic.types import Message
from openai import AzureOpenAI
from openai.types.chat import ChatCompletion
from pydantic import BaseModel

from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)


class TextContent(BaseModel):
    text: str


class ImageContent(BaseModel):
    image_path: str

    def __init__(self, **data):
        super().__init__(**data)
        if not self.image_path or not Path(self.image_path).exists():
            raise ValueError(f"Image file does not exist: {self.image_path}")

    @property
    def data(self) -> str:
        with open(self.image_path, "rb") as f:
            return base64.b64encode(f.read()).decode("utf-8")

    @property
    def media_type(self) -> str:
        return guess_type(self.image_path)[0]


class LLMMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str | list[TextContent | ImageContent]


class LLMRequestParam(BaseModel):
    system: str
    messages: list[LLMMessage]
    model: str | None = None


class LLMRequestServiceInterface(ABC):
    @abstractmethod
    def request(self, param: LLMRequestParam) -> str:
        pass

    def request_json(self, param: LLMRequestParam) -> dict:
        response = self.request(param)
        return self.extract_json(response)

    @staticmethod
    def extract_json(text: str) -> dict:
        # Find the first opening brace
        json_start = text.index("{")

        # Initialize variables for finding the correct closing brace
        count = 0
        json_end = json_start

        # Iterate through the string starting from the first opening brace
        for i in range(json_start, len(text)):
            if text[i] == "{":
                count += 1
            elif text[i] == "}":
                count -= 1
                if count == 0:
                    json_end = i
                    break

        json_str = text[json_start : json_end + 1]
        try:
            return json.loads(json_str)
        except json.JSONDecodeError:
            try:
                return yaml.safe_load(json_str)
            except yaml.YAMLError:
                raise ValueError(f"Failed to parse JSON or YAML: {text}")

    @staticmethod
    def run_parallel(
        fn: Callable[[LLMRequestParam], Any],
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[str]:
        results: list[str | None] = []

        if batch_size is None:
            batch_size = len(params)

        n_batches = (len(params) + batch_size - 1) // batch_size

        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            futures = []
            for i in range(n_batches):
                if i > 0:
                    time.sleep(batch_submit_interval)

                start_index = i * batch_size
                end_index = min((i + 1) * batch_size, len(params))
                batch_params = params[start_index:end_index]

                for param in batch_params:
                    future = executor.submit(fn, param)
                    futures.append((future, param))

            for future, param in futures:
                try:
                    result = future.result()
                    results.append(result)
                except Exception as e:
                    if raise_exception:
                        raise e
                    logger.error(f"Error in LLM request: {e}")
                    results.append(None)

        return results

    def request_parallel(
        self,
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[str]:
        return self.run_parallel(
            self.request,
            params,
            batch_size,
            batch_submit_interval,
            max_workers,
            raise_exception,
        )

    def request_json_parallel(
        self,
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[dict]:
        return self.run_parallel(
            self.request_json,
            params,
            batch_size,
            batch_submit_interval,
            max_workers,
            raise_exception,
        )


class OpenAILLMRequestService(LLMRequestServiceInterface):
    def __init__(self, client: AzureOpenAI):
        self.client = client

    def make_request_param(self, param: LLMRequestParam) -> dict:
        messages = [{"role": "system", "content": param.system}]

        for msg in param.messages:
            if isinstance(msg.content, str):
                messages.append({"role": msg.role, "content": msg.content})
            else:
                content = []
                for c in msg.content:
                    if isinstance(c, TextContent):
                        content.append({"type": "text", "text": c.text})
                    elif isinstance(c, ImageContent):
                        content.append(
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:{c.media_type};base64,{c.data}"
                                },
                            }
                        )
                messages.append({"role": msg.role, "content": content})

        return {"model": param.model, "messages": messages}

    def parse_response(self, response: ChatCompletion) -> str:
        return response.choices[0].message.content

    def request(self, param: LLMRequestParam) -> str:
        request_param = self.make_request_param(param)
        response: ChatCompletion = self.client.chat.completions.create(**request_param)
        return self.parse_response(response)

    def request_json(self, param: LLMRequestParam) -> dict:
        request_param = self.make_request_param(param)
        response: ChatCompletion = self.client.chat.completions.create(
            **request_param, response_format={"type": "json_object"}
        )
        content = self.parse_response(response)
        return json.loads(content)


class AnthropicLLMRequestService(LLMRequestServiceInterface):
    def __init__(self, client: AnthropicBedrock, max_tokens: int = 4096):
        self.client = client
        self.max_tokens = max_tokens

    def make_request_param(self, param: LLMRequestParam) -> dict:
        messages = []
        for msg in param.messages:
            if isinstance(msg.content, str):
                messages.append({"role": msg.role, "content": msg.content})
            else:
                content = []
                for c in msg.content:
                    if isinstance(c, TextContent):
                        content.append({"type": "text", "text": c.text})
                    elif isinstance(c, ImageContent):
                        content.append(
                            {
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": c.media_type,
                                    "data": c.data,
                                },
                            }
                        )
                messages.append({"role": msg.role, "content": content})

        return {
            "model": param.model,
            "system": param.system,
            "messages": messages,
            "max_tokens": self.max_tokens,
        }

    def parse_response(self, response: Message) -> str:
        return response.content[0].text

    def request(self, param: LLMRequestParam) -> str:
        request_param = self.make_request_param(param)
        response: Message = self.client.messages.create(**request_param)
        return self.parse_response(response)


class LLMServiceAdapter:
    """Main entry point for LLM interactions.

    This class provides a unified interface for different LLM providers
    (currently supports OpenAI and Anthropic).

    Args:
        client: LLM client instance (AzureOpenAI or AnthropicBedrock)
        max_tokens: Maximum tokens for response (mainly used for Anthropic)

    Example usage:
        # Single request
        request_param = LLMRequestParam(
            model="gpt-4",
            system="You are a helpful assistant.",
            messages=[LLMMessage(role="user", content="Hello")]
        )
        service = LLMServiceAdapter(client)
        response = service.request(request_param)  # Returns string response

        # JSON response
        json_response = service.request_json(request_param)  # Returns parsed JSON

        # Parallel requests
        params = [
            LLMRequestParam(
                model="gpt-4",
                system="You are a helpful assistant.",
                messages=[LLMMessage(role="user", content=f"Question {i}")]
            )
            for i in range(5)
        ]
        responses = service.request_parallel(
            params,
            batch_size=2,  # Process 2 requests at a time
            batch_submit_interval=1.0,  # Wait 1 second between batches
            max_workers=3  # Use up to 3 threads
        )
    """

    def __init__(self, client: Any, max_tokens: int = 4096):
        self.client = client
        self.max_tokens = max_tokens
        self.service = self.service_factory(client, max_tokens)

    @staticmethod
    def service_factory(
        client: Any, max_tokens: int = 4096
    ) -> OpenAILLMRequestService | AnthropicLLMRequestService:
        """Creates appropriate LLM service based on client type.

        Args:
            client: LLM client instance (OpenAI, Anthropic etc)
            max_tokens: Maximum tokens for response

        Returns:
            LLMRequestService: Appropriate service implementation
        """
        if isinstance(client, AzureOpenAI):
            return OpenAILLMRequestService(client)
        elif isinstance(client, AnthropicBedrock):
            return AnthropicLLMRequestService(client, max_tokens)
        else:
            raise ValueError(f"Unsupported client type: {type(client)}")

    def request(self, param: LLMRequestParam) -> str:
        return self.service.request(param)

    def request_json(self, param: LLMRequestParam) -> dict:
        return self.service.request_json(param)

    def request_parallel(
        self,
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[str]:
        return self.service.request_parallel(
            params,
            batch_size=batch_size,
            batch_submit_interval=batch_submit_interval,
            max_workers=max_workers,
            raise_exception=raise_exception,
        )

    def request_json_parallel(
        self,
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[dict]:
        return self.service.request_json_parallel(
            params,
            batch_size=batch_size,
            batch_submit_interval=batch_submit_interval,
            max_workers=max_workers,
            raise_exception=raise_exception,
        )
