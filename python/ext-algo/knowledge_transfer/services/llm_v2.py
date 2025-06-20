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

See scripts/run_llm_v2.py for complete examples including image analysis and parallel processing.
"""

import base64
import hashlib
import json
import time
from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from enum import Enum
from mimetypes import guess_type
from string import Template
from typing import Any, Callable, Literal

import yaml
from anthropic import AnthropicBedrock
from anthropic._exceptions import (
    APIConnectionError,
    APITimeoutError,
    InternalServerError,
    RateLimitError,
)
from anthropic.types import Message
from openai import AzureOpenAI
from openai.types.chat import ChatCompletion
from pydantic import BaseModel, Field
from tenacity import (
    RetryCallState,
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from ..utils.logger import get_logger

logger = get_logger(__name__)


class LLMModel(Enum):
    GPT_4O = "gpt-4o"
    GPT_4O_MINI = "gpt-4o-mini"
    GPT_4_1 = "gpt-4.1"

class TextContent(BaseModel):
    text: str


class ImageContent(BaseModel):
    image_path: str

    @property
    def data(self) -> str:
        with open(self.image_path, "rb") as f:
            return base64.b64encode(f.read()).decode("utf-8")

    @property
    def media_type(self) -> str:
        return guess_type(self.image_path)[0]


class LLMMessage(BaseModel):
    """LLMのメッセージ"""

    role: Literal["user", "assistant"]
    content: str | list[TextContent | ImageContent]

    def get_content(self) -> str:
        if isinstance(self.content, str):
            return self.content

        content = ""
        for c in self.content:
            if isinstance(c, TextContent):
                content += c.text
            elif isinstance(c, ImageContent):
                content += f"<img src='{c.image_path}'>"
        return content

    @classmethod
    def from_template(
        cls,
        role: Literal["user", "assistant"],
        template: Template,
        **kwargs: dict[str, Any],
    ) -> "LLMMessage":
        return cls(role=role, content=template.safe_substitute(**kwargs))


class HumanMessage(LLMMessage):
    """ユーザーのメッセージ"""

    role: Literal["user"] = "user"

    @classmethod
    def from_template(
        cls, template: Template, **kwargs: dict[str, Any]
    ) -> "HumanMessage":
        return super().from_template(role="user", template=template, **kwargs)


class AIMessage(LLMMessage):
    """AIのメッセージ"""

    role: Literal["assistant"] = "assistant"


class LLMRequestParam(BaseModel):
    system: str
    messages: list[LLMMessage]
    model: str | None = None

    def get_cache_key(self, length: int = 16) -> str:
        """Generate a hash value to be used as a cache key."""
        dict_repr = self.model_dump(exclude_none=True)

        # Replace image paths with their corresponding hashes
        def replace_image_content(content):
            if isinstance(content, ImageContent):
                return {"hash": content.hash}
            elif isinstance(content, TextContent):
                return {"text": content.text}
            else:
                return content

        for message in dict_repr["messages"]:
            if isinstance(message["content"], list):
                message["content"] = [
                    replace_image_content(c) for c in message["content"]
                ]
            elif isinstance(message["content"], str):
                continue
            else:
                pass

        json_str = json.dumps(dict_repr, sort_keys=True)
        full_hash = hashlib.sha256(json_str.encode("utf-8")).hexdigest()
        return full_hash[:length]


class LLMRequestServiceInterface(ABC):
    @abstractmethod
    def request(self, param: LLMRequestParam) -> str:
        pass

    def request_json(self, param: LLMRequestParam) -> dict:
        response = self.request(param)
        return self.extract_json(response)

    @staticmethod
    def extract_json(text: str) -> dict:
        """テキストからJSONを抽出する"""
        try:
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
        except ValueError as e:
            if "substring not found" in str(e):
                raise ValueError(f"No JSON object found in the text: {text[:100]}...")
            raise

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
                    logger.warning("Failed to request: %s", e)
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
    def __init__(self, client: AzureOpenAI, max_json_retries: int = 3):
        self.client = client
        self.max_json_retries = max_json_retries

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
        """
        JSON形式のレスポンスを取得する
        JSON形式でなかった場合は、retryを行う
        """
        for attempt in range(self.max_json_retries):
            try:
                request_param = self.make_request_param(param)
                response: ChatCompletion = self.client.chat.completions.create(
                    **request_param, response_format={"type": "json_object"}
                )
                content = self.parse_response(response)

                return json.loads(content)
            except json.JSONDecodeError as e:
                if attempt == self.max_json_retries - 1:
                    # 最後の試行でも失敗した場合は例外を発生させる
                    logger.error(
                        f"JSON decode failed after {self.max_json_retries} attempts: {e}"
                    )
                    raise
                logger.warning(
                    f"JSON decode failed (attempt {attempt + 1}/{self.max_json_retries}): {e}. Retrying LLM request..."
                )


class AnthropicLLMRequestService(LLMRequestServiceInterface):
    def __init__(
        self,
        client: AnthropicBedrock,
        max_tokens: int = 4096,
        max_retries: int = 3,
        retry_min_wait: float = 2,
        retry_max_wait: float = 60,
        retry_multiplier: float = 1.5,
        enable_thinking: bool = False,
        budget_tokens: int = 10000,
    ):
        self.client = client
        self.max_tokens = max_tokens
        self.max_retries = max_retries
        self.retry_min_wait = retry_min_wait
        self.retry_max_wait = retry_max_wait
        self.retry_multiplier = retry_multiplier
        self.enable_thinking = enable_thinking
        self.budget_tokens = budget_tokens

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

        param = {
            "model": param.model,
            "system": param.system,
            "messages": messages,
            "max_tokens": self.max_tokens,
        }

        if self.enable_thinking:
            param["thinking"] = {
                "type": "enabled",
                "budget_tokens": self.budget_tokens,
            }

        return param

    def parse_response(self, response: Message) -> str:
        for content in response.content:
            if content.type == "thinking":
                logger.debug("thinking: %s", content.thinking)
            elif content.type == "text":
                return content.text
        return ""

    def request(self, param: LLMRequestParam) -> str:
        """
        リクエストを送信し、再試行ロジックを適用します。
        再試行回数と待機時間はインスタンス生成時に設定されます。
        max_tokensに達した場合、続きを自動的に取得します。
        """

        def log_retry(retry_state: RetryCallState):
            exception = retry_state.outcome.exception()
            attempt = retry_state.attempt_number
            logger.warning(
                f"Retry attempt {attempt}/{self.max_retries} due to error: {exception.__class__.__name__}: {exception}"
            )

        @retry(
            stop=stop_after_attempt(self.max_retries),
            wait=wait_exponential(
                multiplier=self.retry_multiplier,
                min=self.retry_min_wait,
                max=self.retry_max_wait,
            ),
            retry=retry_if_exception_type(
                (
                    APIConnectionError,
                    APITimeoutError,
                    RateLimitError,
                    InternalServerError,
                )
            ),
            before_sleep=log_retry,  # リトライ前にログを出力
            reraise=True,
        )
        def _request_with_retry():
            request_param = self.make_request_param(param)
            response: Message = self.client.messages.create(**request_param)

            # レスポンスを解析
            text = self.parse_response(response)

            # max_tokensで切れた場合、続きを取得
            if response.stop_reason == "max_tokens":
                logger.warning("max_tokensで切れたため、続きを取得します。")
                logger.warning("text: %s", text)
                new_messages = param.messages.copy()

                # 最後が「user」の場合、assistantの回答を追加
                if new_messages[-1].role == "user":
                    new_messages.append(LLMMessage(role="assistant", content=text))

                # 続きを求める新しいメッセージを追加
                continuation_prompt = """
Please continue EXACTLY where you left off due to the token limit.
Do NOT repeat any content you've already generated.
Do NOT add any explanations or new introduction.
Do NOT start from the beginning of the JSON.
ONLY generate the remaining part of the JSON structure that was cut off.
Make sure the continuation results in a valid, complete JSON when combined with your previous response.
                """
                new_messages.append(
                    LLMMessage(role="user", content=continuation_prompt)
                )

                # 新しいパラメータでリクエスト
                continuation_param = LLMRequestParam(
                    system=param.system, messages=new_messages, model=param.model
                )

                # 続きを取得
                continuation_response = self.client.messages.create(
                    **self.make_request_param(continuation_param)
                )
                continuation_text = self.parse_response(continuation_response)
                logger.warning("continuation_text: %s", continuation_text)

                # 元のテキストと結合
                text = text + continuation_text

            return text

        return _request_with_retry()


class LLMServiceAdapter:
    """Main entry point for LLM interactions.

    This class provides a unified interface for different LLM providers
    (currently supports OpenAI and Anthropic).

    Args:
        client: LLM client instance (AzureOpenAI or AnthropicBedrock)
        max_tokens: Maximum tokens for response (mainly used for Anthropic)
    """

    def __init__(
        self,
        client: Any,
        max_tokens: int = 8000,
        max_retries: int = 3,
        retry_min_wait: float = 2,
        retry_max_wait: float = 60,
        retry_multiplier: float = 1.5,
        enable_thinking: bool = False,
        budget_tokens: int = 10000,
    ):
        self.client = client
        self.max_tokens = max_tokens
        self.service = self.service_factory(
            client,
            max_tokens,
            max_retries,
            retry_min_wait,
            retry_max_wait,
            retry_multiplier,
            enable_thinking,
            budget_tokens,
        )

    @staticmethod
    def service_factory(
        client: Any,
        max_tokens: int = 4096,
        max_retries: int = 3,
        retry_min_wait: float = 2,
        retry_max_wait: float = 60,
        retry_multiplier: float = 1.5,
        enable_thinking: bool = False,
        budget_tokens: int = 10000,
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
            return AnthropicLLMRequestService(
                client,
                max_tokens,
                max_retries,
                retry_min_wait,
                retry_max_wait,
                retry_multiplier,
                enable_thinking,
                budget_tokens,
            )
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


class LLMMetric(BaseModel):
    """LLMのメトリクスを定義するモデル"""

    model: str = Field(description="使用したLLMモデルの名前")
    prompt_tokens: int = Field(description="プロンプトのトークン数")
    completion_tokens: int = Field(description="生成された応答のトークン数")
    total_tokens: int = Field(description="プロンプトと応答の合計トークン数")
    latency: float | None = Field(
        default=None, description="リクエストにかかった時間（秒）"
    )
    cache_hit: bool | None = Field(default=None, description="キャッシュヒットの有無")
    timestamp: str = Field(
        default_factory=lambda: datetime.now().isoformat(),
        description="メトリクスを記録した時刻（ISO形式）",
    )
    label: str | None = Field(default=None, description="メトリクスに付与するラベル")

    def cost(
        self, price_per_prompt_token: float, price_per_completion_token: float
    ) -> float:
        return (
            self.prompt_tokens * price_per_prompt_token
            + self.completion_tokens * price_per_completion_token
        )
