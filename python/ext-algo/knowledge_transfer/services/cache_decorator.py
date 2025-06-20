"""LLM Response Cache Wrapper

This module provides caching functionality for LLM (Large Language Model) responses.
It helps reduce API costs and response times by storing responses in a local JSON file.

Key Features:
- Thread-safe caching using file-based storage
- Metadata storage including timestamps and request parameters
- Automatic cache directory creation
"""

import json
import logging
import os
import time
from abc import ABC, abstractmethod
from datetime import datetime
from typing import Optional

from .llm_v2 import (
    LLMMessage,
    LLMMetric,
    LLMRequestParam,
    LLMRequestServiceInterface,
    LLMServiceAdapter,
    TextContent,
)


class CacheServiceInterface(ABC):
    @abstractmethod
    def read(self, key: str) -> Optional[str]:
        pass

    @abstractmethod
    def write(self, key: str, value: str) -> None:
        pass


class LocalCache(CacheServiceInterface):
    """LLMレスポンスのキャッシュをローカルに保存するクラス(CacheDecorator_v2用)"""
    def __init__(self, cache_dir: str = "llm_cache"):
        self.cache_dir = cache_dir
        os.makedirs(os.path.abspath(self.cache_dir), exist_ok=True)

    def _get_cache_path(self, key: str) -> str:
        return os.path.join(self.cache_dir, f"{key}.json")

    def write(self, key: str, value: str) -> None:
        """
        キャッシュにレスポンス文字列のみを保存
        """
        cache_path = self._get_cache_path(key)
        with open(cache_path, "w", encoding="utf-8") as f:
            json.dump({"response": value}, f, ensure_ascii=False, indent=4)

    def read(self, key: str) -> Optional[str]:
        """
        キャッシュからレスポンス文字列を取得
        """
        cache_path = self._get_cache_path(key)
        if not os.path.exists(cache_path):
            return None
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                cache_entry = json.load(f)
            return cache_entry["response"]
        except json.JSONDecodeError:
            return None


class CacheDecorator_v2(LLMRequestServiceInterface):
    """
    LLMサービスにキャッシュを適用するクラス

    使い方:

    ```python
    service = LLMServiceAdapter(client)
    cache_decorator = CacheDecorator(service)
    response = cache_decorator.request(param)
    ```
    """

    def __init__(
        self,
        service: LLMServiceAdapter,
        cache_service: CacheServiceInterface = LocalCache(),
        verbose: bool = True,
        logger: logging.Logger | None = None,
    ):
        """
        Args:
            service (LLMServiceAdapter): キャッシュを適用するサービスインスタンス
            cache_service (CacheServiceInterface): キャッシュサービスのインスタンス
            verbose (bool): ログの詳細度
            logger (logging.Logger | None): カスタムロガー
        """
        self.service = service
        self.cache = cache_service
        self.logger = logger or logging.getLogger(__name__)

        # ログ設定
        if logger is None:
            # default logger
            self.logger = logging.getLogger(__name__)
            if verbose:
                self.logger.setLevel(logging.INFO)
                handler = logging.StreamHandler()
                handler.setFormatter(
                    logging.Formatter(
                        fmt="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
                        datefmt="%Y-%m-%d %H:%M:%S",
                    )
                )
                self.logger.addHandler(handler)
            else:
                self.logger.setLevel(logging.CRITICAL + 1)
                self.logger.addHandler(logging.NullHandler())
                self.logger.propagate = False

    def request(self, param: LLMRequestParam) -> str:
        """
        LLMサービスのリクエストを実行し、キャッシュを活用してレスポンスを返す

        Args:
            param (LLMRequestParam): LLMリクエストパラメータ

        Returns:
            str: LLMレスポンス
        """
        # キャッシュキーを生成
        cache_key = param.get_cache_key()

        # キャッシュからレスポンスを取得
        cached_response = self.cache.read(cache_key)
        if cached_response is not None:
            self.logger.info(
                f"キャッシュからレスポンスを取得しました。キー: {cache_key}"
            )
            return cached_response

        # キャッシュにない場合、リクエストを実行
        response = self.service.request(param)
        self.cache.write(key=cache_key, value=response)
        self.logger.info(
            f"新しいレスポンスを取得し、キャッシュに保存しました。キー: {cache_key}"
        )
        return response

    def request_parallel(
        self,
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[str]:
        """
        パラレルリクエスト時にキャッシュを活用

        Args:
            params (list[LLMRequestParam]): LLMリクエストパラメータのリスト
            batch_size (int | None): バッチサイズ。デフォルトはNone
            batch_submit_interval (float): バッチ送信間隔。デフォルトは0.0
            max_workers (int): 最大ワーカー数。デフォルトは10
            raise_exception (bool): 例外を発生させるかどうか。デフォルトはFalse

        Returns:
            list[str]: LLMレスポンスのリスト
        """
        return self.service.service.run_parallel(
            self.request,
            params,
            batch_size,
            batch_submit_interval,
            max_workers,
            raise_exception,
        )



class LLMCache:
    """LLMレスポンスのキャッシュをローカルに保存するクラス(CacheDecorator用)"""
    def __init__(self, cache_dir: str = "llm_cache", max_length: int = 100):
        self.cache_dir = cache_dir
        self.max_length = max_length
        os.makedirs(os.path.abspath(self.cache_dir), exist_ok=True)

    def _get_cache_path(self, key: str) -> str:
        return os.path.join(self.cache_dir, f"{key}.json")

    def set(self, key: str, value: str, param: LLMRequestParam):
        cache_entry = {
            "response": value,
            "timestamp": datetime.now().isoformat(),  # ISO形式の文字列に変更
            "metadata": {
                "model": param.model,
                "system": (
                    param.system[: self.max_length] + "..."
                    if len(param.system) > self.max_length
                    else param.system
                ),
                "message_count": len(param.messages),
                "last_user_message": self._get_last_user_message(param.messages),
            },
        }
        cache_path = self._get_cache_path(key)
        with open(cache_path, "w", encoding="utf-8") as f:
            json.dump(cache_entry, f, ensure_ascii=False, indent=4)

    def get(self, key: str) -> Optional[str]:
        cache_path = self._get_cache_path(key)
        if not os.path.exists(cache_path):
            return None
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                cache_entry = json.load(f)
            return cache_entry["response"]
        except json.JSONDecodeError:
            return None

    def get_with_metadata(self, key: str) -> Optional[dict]:
        cache_path = self._get_cache_path(key)
        if not os.path.exists(cache_path):
            return None
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except json.JSONDecodeError:
            return None

    def _get_last_user_message(self, messages: list[LLMMessage]) -> str:
        for msg in reversed(messages):
            if msg.role == "user":
                if isinstance(msg.content, str):
                    content = msg.content
                else:
                    # 複数のコンテンツタイプがある場合はテキストのみを抽出
                    content = " ".join(
                        c.text for c in msg.content if isinstance(c, TextContent)
                    )
                return (
                    content[: self.max_length] + "..."
                    if len(content) > self.max_length
                    else content
                )
        return ""


class CacheDecorator(LLMRequestServiceInterface):
    """
    LLMサービスにキャッシュを適用するクラス

    使い方:

    ```python
    service = LLMServiceAdapter(client)
    cache_decorator = CacheDecorator(service)
    response = cache_decorator.request(param)
    ```
    """

    def __init__(
        self,
        service: LLMServiceAdapter,
        cache_dir: str = "llm_cache",
        verbose: bool = True,
        logger: logging.Logger | None = None,
    ):
        """
        Args:
            service (LLMServiceAdapter): キャッシュを適用するサービスインスタンス
            cache_file (str, optional): キャッシュディレクトリのパス。デフォルトは "llm_cache"
        """
        self.service = service
        self.cache = LLMCache(cache_dir=cache_dir)
        self.logger = logger or logging.getLogger(__name__)

        # logging setup
        if logger is None:
            # default logger
            self.logger = logging.getLogger(__name__)
            if verbose:
                self.logger.setLevel(logging.INFO)
                handler = logging.StreamHandler()
                handler.setFormatter(
                    logging.Formatter(
                        fmt="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
                        datefmt="%Y-%m-%d %H:%M:%S",
                    )
                )
                self.logger.addHandler(handler)
            else:
                self.logger.setLevel(logging.CRITICAL + 1)
                self.logger.addHandler(logging.NullHandler())
                self.logger.propagate = False
        else:
            # custom logger
            self.logger = logger

    def request(self, param: LLMRequestParam) -> str:
        """
        LLMサービスのリクエストを実行し、キャッシュを活用してレスポンスを返す

        Args:
            param (LLMRequestParam): LLMリクエストパラメータ

        Returns:
            str: LLMレスポンス
        """
        start = time.time()
        cache_key = param.get_cache_key()
        cached_response = self.cache.get(cache_key)
        if cached_response is not None:
            self.logger.info(
                f"キャッシュからレスポンスを取得しました。キー: {cache_key}"
            )
            return cached_response

        # キャッシュにない場合、リクエストを実行
        response = self.service.request(param)
        self.cache.set(key=cache_key, value=response, param=param)
        self.logger.info(
            f"新しいレスポンスを取得し、キャッシュに保存しました。キー: {cache_key}"
        )
        return response

    def request_parallel(
        self,
        params: list[LLMRequestParam],
        batch_size: int | None = None,
        batch_submit_interval: float = 0.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ) -> list[str]:
        """
        パラレルリクエスト時にキャッシュを活用

        Args:
            params (list[LLMRequestParam]): LLMリクエストパラメータのリスト
            batch_size (int | None): バッチサイズ。デフォルトはNone
            batch_submit_interval (float): バッチ送信間隔。デフォルトは0.0
            max_workers (int): 最大ワーカー数。デフォルトは10
            raise_exception (bool): 例外を発生させるかどうか。デフォルトはFalse

        Returns:
            list[str]: LLMレスポンスのリスト
        """
        return self.service.service.run_parallel(
            self.request,
            params,
            batch_size,
            batch_submit_interval,
            max_workers,
            raise_exception,
        )
