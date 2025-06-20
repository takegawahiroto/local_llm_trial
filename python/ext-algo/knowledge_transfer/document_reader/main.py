from abc import ABC, abstractmethod

from ..core.document import DocumentParsedResult, DocumentReaderResult
from ..services.llm_v2 import LLMServiceAdapter
from ..utils.logger import get_logger
from .document_knowhow_extractor import DocumentKnowhowExtractor
from .document_knowhow_formatter import DocumentKnowhowFormatter
from .document_knowhow_modifier import DocumentKnowhowModifier
from .document_parser import PDFMinerTextParser
from .page_selection_strategy import PageSelectionStrategy
from .question_creator import DocumentBasedQuestionCreator

logger = get_logger(__name__)


class DocumentReaderInterface(ABC):
    @abstractmethod
    def read(self, pdf_path: str) -> DocumentReaderResult:
        """
        ドキュメントを読み込む。
        画像はimage_save_dirに保存される。
        """
        pass


class DocumentReader(DocumentReaderInterface):
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        image_save_dir: str,
        model_name: str,
        max_page_limit: int = 20,
        batch_size: int = 20,
        batch_submit_interval: float = 1.0,
        max_workers: int = 20,
        raise_exception: bool = False,
    ):
        self.llm_service = llm_service
        self.image_save_dir = image_save_dir
        self.model_name = model_name
        self.max_page_limit = max_page_limit

        # バッチ処理パラメータ
        self.batch_size = batch_size
        self.batch_submit_interval = batch_submit_interval
        self.max_workers = max_workers
        self.raise_exception = raise_exception

    def read(self, pdf_path: str) -> DocumentReaderResult:
        """
        ドキュメントを読み込む。
        画像はimage_save_dirに保存される。
        """
        logger.info("ドキュメント読み込み開始: %s", pdf_path)

        logger.info("ドキュメントのパース処理を実行中")
        document_parsed_result = self.parse(pdf_path)

        logger.info("ドキュメントからノウハウを抽出中")
        document_result = self.extract_document_knowhow(document_parsed_result)

        # logger.info("抽出したノウハウを再精査中")
        # document_result = self.modify_extracted_knowhow(document_result)

        # ドキュメントから重要ページを選択（ページ数が多い場合）
        important_pages = self.select_important_pages(document_result)

        logger.info("ドキュメントから質問を生成中")
        document_result = self.create_document_based_questions(
            document_result, important_pages
        )

        logger.info("ドキュメント読み込み完了")
        return document_result

    def select_important_pages(
        self, document_result: DocumentReaderResult
    ) -> list[int] | None:
        """
        ドキュメントから重要ページを選択する

        Args:
            document_result: ノウハウ抽出済みのドキュメント結果

        Returns:
            選択された重要ページのリスト。ページ数が上限以下の場合はNone
        """
        total_pages = len(document_result.get_page_numbers())
        important_pages = None

        if total_pages > self.max_page_limit:
            logger.info(
                f"ページ数が多いため({total_pages}ページ)、重要ページを選択します(上限: {self.max_page_limit}ページ)"
            )
            page_selection_strategy = PageSelectionStrategy(
                llm_service=self.llm_service,
                model_name=self.model_name,
                max_page_limit=self.max_page_limit,
                batch_size=self.batch_size,
                batch_submit_interval=self.batch_submit_interval,
                max_workers=self.max_workers,
                raise_exception=self.raise_exception,
            )
            important_pages = page_selection_strategy.select_important_pages(
                document_result
            )

            # 選択されたページの情報をログに出力
            logger.info(
                f"選択された重要ページ: {important_pages} (合計: {len(important_pages)}ページ)"
            )

            # 選択されたページ情報をメタデータとして保存
            if not hasattr(document_result, "metadata"):
                document_result.metadata = {}
            document_result.metadata["selected_important_pages"] = {
                "total_pages": total_pages,
                "selected_pages": important_pages,
                "selection_method": "document_reader_page_selection",
            }

        return important_pages

    def parse(self, pdf_path: str) -> DocumentParsedResult:
        """
        ノウハウとは独立に、ドキュメントに記載のテキスト情報を中立的に抽出する
        """
        parser = PDFMinerTextParser(self.image_save_dir)
        return parser.parse(pdf_path)

    def extract_document_knowhow(
        self, document_parsed_result: DocumentParsedResult
    ) -> DocumentReaderResult:
        """
        パース結果をもとに、ドキュメントからノウハウを抽出する
        """

        # ノウハウ抽出(平文)
        extractor = DocumentKnowhowExtractor(
            self.llm_service,
            self.model_name,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )
        plain_knowhows = extractor.extract(document_parsed_result)

        # ノウハウ様式変換(JSONフォーマットに変換)
        formatter = DocumentKnowhowFormatter(
            self.llm_service,
            self.model_name,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )
        formatted_knowhows = formatter.format(plain_knowhows)

        return DocumentReaderResult(
            document_parsed_result=document_parsed_result,
            document_knowhow=formatted_knowhows,
            document_knowhow_plain=plain_knowhows,
        )

    def modify_extracted_knowhow(
        self, document_result: DocumentReaderResult
    ) -> DocumentReaderResult:
        """
        抽出したノウハウを再精査する
        """
        modifier = DocumentKnowhowModifier(
            self.llm_service,
            self.model_name,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )
        return modifier.modify(document_result)

    def create_document_based_questions(
        self, document_result: DocumentReaderResult, target_pages: list[int] = None
    ) -> DocumentReaderResult:
        """
        ドキュメントから質問を生成する

        Args:
            document_result: ドキュメントの読み取り結果
            target_pages: 質問を生成する対象ページのリスト。Noneの場合は全ページが対象

        Returns:
            質問が生成されたDocumentReaderResult
        """
        creator = DocumentBasedQuestionCreator(
            self.llm_service,
            self.model_name,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )
        return creator.create_questions(document_result, target_pages)
