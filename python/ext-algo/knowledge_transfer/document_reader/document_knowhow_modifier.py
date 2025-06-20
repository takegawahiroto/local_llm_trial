from abc import ABC, abstractmethod

from ..core.document import DocumentKnowhow, DocumentReaderResult, ModifiedKnowhowItem
from ..services.llm_v2 import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)
from ..utils.logger import get_logger
from .prompts import system_prompt_document_knowhow_modifier as DEFAULT_SYSTEM_PROMPT

logger = get_logger(__name__)


class DocumentKnowhowModifierInterface(ABC):
    @abstractmethod
    def modify(self, document_result: DocumentReaderResult) -> DocumentReaderResult:
        pass


class DocumentKnowhowModifier(DocumentKnowhowModifierInterface):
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

    def modify(self, document_result: DocumentReaderResult) -> DocumentReaderResult:
        # ページごとにノウハウを処理
        document_knowhow = document_result.document_knowhow
        modified_knowhow_items = []

        # ページごとにグループ化
        page_numbers = document_result.get_page_numbers()
        pages_knowhow = {
            page_number: document_knowhow.get_page_knowhows(page_number)
            for page_number in page_numbers
        }

        # 並列処理用のリクエストパラメータリストを作成
        request_params = []
        page_items_map = {}  # ページ番号とアイテムのマッピングを保持

        for page_number, items in pages_knowhow.items():
            # ページごとのノウハウをトピックでグループ化
            knowhow_by_topic = {}
            for item in items:
                if item.topic not in knowhow_by_topic:
                    knowhow_by_topic[item.topic] = []
                knowhow_by_topic[item.topic].append(item)

            # 修正用のリクエストを作成
            request_param = self._prepare_modification_request(
                knowhow_by_topic, page_number, document_result
            )
            request_params.append(request_param)
            page_items_map[page_number] = items

        # 並列でLLMリクエストを実行
        responses = self.llm_service.request_json_parallel(
            request_params,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )

        # レスポンスを処理
        for page_number, response in zip(page_items_map.keys(), responses):
            if response:
                try:
                    items = page_items_map[page_number]
                    modified_items = self._process_modification_response(
                        response, items
                    )
                    modified_knowhow_items.extend(modified_items)
                except Exception as e:
                    logger.error(
                        f"Error processing modifications for page {page_number}: {e}"
                    )
                    # エラーが発生した場合は元のアイテムを使用
                    modified_knowhow_items.extend(page_items_map[page_number])
            else:
                logger.warning(
                    f"No response from page {page_number}. Using original knowhow."
                )
                # レスポンスがない場合は元のアイテムを使用
                modified_knowhow_items.extend(page_items_map[page_number])

        # 修正されたノウハウを含む新しいDocumentReaderResultを返す
        return DocumentReaderResult(
            document_parsed_result=document_result.document_parsed_result,
            document_knowhow=DocumentKnowhow(knowhow_items=modified_knowhow_items),
        )

    def _prepare_modification_request(
        self, knowhow_by_topic, page_number, document_result: DocumentReaderResult
    ):
        """修正用のLLMリクエストを準備する"""
        # ノウハウをテキスト形式に変換
        knowhow_text = ""
        for topic, items in knowhow_by_topic.items():
            knowhow_text += f"トピック: {topic}\n"
            for i, item in enumerate(items):
                knowhow_text += f"  知識ID: {item.id}\n"
                knowhow_text += f"  知識内容: {item.content}\n\n"
            knowhow_text += "---\n"

        # コンテンツリストを作成
        content = []

        # DocumentReaderResultから画像パスとテキストを取得
        image_path = document_result.get_page_image_path(page_number)
        parsed_text = None

        # DocumentParsedResultからテキストを取得
        for page in document_result.document_parsed_result.pages:
            if page.page_number == page_number:
                parsed_text = page.page_content
                break

        # 画像を追加
        if image_path:
            content.append(ImageContent(image_path=image_path))

        # テキストを追加
        if parsed_text and parsed_text != "":
            content.append(
                TextContent(text=f"文書から抽出されたテキスト:\n\n{parsed_text}")
            )

        # ノウハウテキストを追加
        content.append(TextContent(text=f"抽出されたノウハウ:\n\n{knowhow_text}"))

        messages = [LLMMessage(role="user", content=content)]

        # リクエストパラメータを作成
        return LLMRequestParam(
            system=self.system_prompt,
            messages=messages,
            model=self.model_name,
        )

    def _process_modification_response(self, response, original_items):
        """LLMのレスポンスを処理して修正されたノウハウを返す"""
        # 修正されたアイテムを処理
        modified_items = []
        updates = response.get("updates", [])

        # IDマッピングを作成
        id_mapping = {item.id: item for item in original_items}

        # 更新が必要なアイテムを処理
        updated_ids = set()
        for update in updates:
            id = update.get("id")
            if id in id_mapping:
                original_item = id_mapping[id]
                updated_ids.add(id)

                # 修正内容を取得
                modified_content = update.get("修正後", "")

                # 修正後の内容が空文字の場合は、そのアイテムを削除対象とする
                if modified_content == "":
                    continue

                # 修正されたアイテムを作成
                modified_item = ModifiedKnowhowItem(
                    id=original_item.id,  # 元のIDを保持
                    topic=original_item.topic,
                    content=modified_content,
                    level=original_item.level,
                    category=original_item.category,
                    page=original_item.page,
                    modified_reason=update.get("修正理由", ""),
                    content_before=original_item.content,
                )
                modified_items.append(modified_item)

        # 修正されなかったアイテムも ModifiedKnowhowItem として追加
        for id, item in id_mapping.items():
            if id not in updated_ids:
                # 修正されていないが、ModifiedKnowhowItem として統一
                modified_item = ModifiedKnowhowItem(
                    id=item.id,
                    topic=item.topic,
                    content=item.content,
                    level=item.level,
                    category=item.category,
                    page=item.page,
                    modified_reason=None,  # 修正理由なし
                    content_before=None,  # 修正前の内容なし
                )
                modified_items.append(modified_item)

        return modified_items
