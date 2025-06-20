from abc import ABC, abstractmethod

from ..core.document import (
    DocumentKnowhow,
    DocumentReaderResult,
    KnowhowItem,
    KnowhowPlainItem,
)
from ..services.llm_v2 import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)
from ..utils.logger import get_logger
from .document_parser import DocumentParsedResult
from .prompts import system_prompt_document_knowhow_formatter as DEFAULT_SYSTEM_PROMPT

logger = get_logger(__name__)


class DocumentKnowhowFormatterInterface(ABC):
    @abstractmethod
    def format(
        self, document_parsed_result: DocumentParsedResult
    ) -> DocumentReaderResult:
        pass


class DocumentKnowhowFormatter(DocumentKnowhowFormatterInterface):
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        system_prompt: str | None = None,
        batch_size: int = 5,
        batch_submit_interval: float = 1.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ):
        self.llm_service = llm_service
        self.model_name = model_name
        self.system_prompt = system_prompt or DEFAULT_SYSTEM_PROMPT

        # バッチ処理パラメータ
        self.batch_size = batch_size
        self.batch_submit_interval = batch_submit_interval
        self.max_workers = max_workers
        self.raise_exception = raise_exception

    def format(
        self, document_knowhow_result: list[KnowhowPlainItem]
    ) -> DocumentKnowhow:
        # 各ページに対するリクエストパラメータを作成
        request_params = []

        for knowhows in document_knowhow_result.knowhow_items:
            # LLMに送信するパラメータを作成
            param = self._create_llm_request_param(
                parsed_text=knowhows.content,
                page_number=knowhows.page,
            )
            request_params.append(param)

        # 並列処理でLLMリクエストを実行
        responses = self.llm_service.request_json_parallel(
            params=request_params,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )

        # 結果を処理
        knowhow_items = []
        for i, response in enumerate(responses):
            if response:
                try:
                    # 各ページの知識を処理
                    for knowhow in response["knowhows"]:
                        page_knowhow_items = self._process_extracted_knowledge(
                            knowhow, document_knowhow_result.knowhow_items[i].page
                        )
                        knowhow_items.extend(page_knowhow_items)
                except Exception as e:
                    logger.error(
                        f"Error processing knowledge from page {document_knowhow_result.knowhow_items[i].page}: {e}"
                    )
            else:
                logger.error(
                    f"No response from page {document_knowhow_result.knowhow_items[i].page}"
                )

        return DocumentKnowhow(knowhow_items=knowhow_items)

    def _create_llm_request_param(
        self, parsed_text: str, page_number: int
    ) -> LLMRequestParam:
        """LLMに送信するパラメータを作成する"""
        # 画像と抽出されたテキストを含むメッセージを作成
        content = []

        # テキストを追加（元の実装に合わせて、プレフィックスなしでテキストを追加）
        if parsed_text and parsed_text != "":
            content.append(TextContent(text=parsed_text))

        # 空のテキストコンテンツは追加しない（元の実装に合わせる）
        messages = [LLMMessage(role="user", content=content)]

        # リクエストパラメータを作成（max_tokensを追加）
        return LLMRequestParam(
            system=self.system_prompt,
            messages=messages,
            model=self.model_name,
        )

    def _process_extracted_knowledge(
        self, formatted_knowledge: dict, page_number: int
    ) -> list[KnowhowItem]:
        """抽出された知識をKnowhowItemに変換する"""
        knowhow_items = []

        # 抽出された知識の構造に応じて処理
        knowhow_item = KnowhowItem(
            action=formatted_knowledge.get("action", ""),
            conditions=formatted_knowledge.get("conditions", ""),
            rationale=formatted_knowledge.get("rationale", ""),
            tips=formatted_knowledge.get("tips", ""),
            page=page_number,
        )
        knowhow_items.append(knowhow_item)

        return knowhow_items
