from abc import ABC, abstractmethod

from ..core.document import DocumentKnowhowPlain, KnowhowPlainItem
from ..services.llm_v2 import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)
from ..utils.logger import get_logger
from .document_parser import DocumentParsedResult
from .prompts import system_prompt_document_knowhow_extractor as DEFAULT_SYSTEM_PROMPT

logger = get_logger(__name__)


class DocumentKnowhowExtractorInterface(ABC):
    @abstractmethod
    def extract(self, document_parsed_result: DocumentParsedResult) -> dict[int, str]:
        pass


class DocumentKnowhowExtractor(DocumentKnowhowExtractorInterface):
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

    def extract(self, document_parsed_result: DocumentParsedResult) -> dict[int, str]:
        # 各ページに対するリクエストパラメータを作成
        request_params = []

        for page in document_parsed_result.pages:
            page_number = page.page_number
            page_content = page.page_content
            image_path = page.image_path

            # LLMに送信するパラメータを作成
            param = self._create_llm_request_param(
                parsed_text=page_content,
                target_image_path=image_path,
            )
            request_params.append(param)

        # 並列処理でLLMリクエストを実行
        responses = self.llm_service.request_parallel(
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
                    knowhow_items.append(
                        KnowhowPlainItem(
                            content=response,
                            page=document_parsed_result.pages[i].page_number,
                        )
                    )
                except Exception as e:
                    logger.error(
                        f"Error processing knowledge from page {document_parsed_result.pages[i].page_number}: {e}"
                    )
            else:
                logger.error(
                    f"No response from page {document_parsed_result.pages[i].page_number}"
                )
        return DocumentKnowhowPlain(knowhow_items=knowhow_items)

    def _create_llm_request_param(
        self,
        parsed_text: str,
        target_image_path: str,
    ) -> LLMRequestParam:
        """LLMに送信するパラメータを作成する"""
        # 画像と抽出されたテキストを含むメッセージを作成
        content = []

        # 画像を追加
        content.append(ImageContent(image_path=target_image_path))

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
