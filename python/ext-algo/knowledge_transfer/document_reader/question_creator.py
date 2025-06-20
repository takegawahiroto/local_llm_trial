from abc import ABC, abstractmethod
from typing import Optional

import yaml

from ..core.document import DocumentReaderResult, KnowhowItem
from ..core.document_based_question import (
    DocumentBasedQuestion,
    DocumentBasedQuestionList,
)
from ..services.llm_v2 import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)
from ..utils.logger import get_logger
from .prompts import (
    system_prompt_document_question_creator as DEFAULT_QUESTION_SYSTEM_PROMPT,
)
from .prompts import system_prompt_document_summarizer as DEFAULT_SUMMARY_SYSTEM_PROMPT

logger = get_logger(__name__)


class DocumentBasedQuestionCreatorInterface(ABC):
    @abstractmethod
    def create_questions(
        self, document_reader_result: DocumentReaderResult
    ) -> DocumentReaderResult:
        pass


class DocumentBasedQuestionCreator(DocumentBasedQuestionCreatorInterface):
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        question_system_prompt: Optional[str] = None,
        summary_system_prompt: Optional[str] = None,
        max_knowhow_items: int = 300,
        batch_size: int = 20,
        batch_submit_interval: float = 1.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ):
        self.llm_service = llm_service
        self.model_name = model_name
        self.question_system_prompt = (
            question_system_prompt or DEFAULT_QUESTION_SYSTEM_PROMPT
        )
        self.summary_system_prompt = (
            summary_system_prompt or DEFAULT_SUMMARY_SYSTEM_PROMPT
        )
        self.max_knowhow_items = max_knowhow_items

        # バッチ処理パラメータ
        self.batch_size = batch_size
        self.batch_submit_interval = batch_submit_interval
        self.max_workers = max_workers
        self.raise_exception = raise_exception

    def create_questions(
        self,
        document_reader_result: DocumentReaderResult,
        target_pages: list[int] | None = None,
    ) -> DocumentReaderResult:
        """文書から質問を生成する

        Args:
            document_reader_result: ドキュメント読み取り結果
            target_pages: 質問を生成する対象ページのリスト。Noneの場合は全ページが対象

        Returns:
            質問が生成されたDocumentReaderResult
        """
        # まず文書の要約を生成（全ページの情報を利用）
        logger.info("文書の要約を生成中")
        document_summary = self._create_document_summary(document_reader_result)

        # 対象ページを決定
        all_page_numbers = document_reader_result.get_page_numbers()
        if target_pages is not None:
            page_numbers = [p for p in all_page_numbers if p in target_pages]
            logger.info(
                f"指定された{len(target_pages)}ページのうち、{len(page_numbers)}ページについて質問を生成します"
            )
        else:
            page_numbers = all_page_numbers
            logger.info(f"全{len(page_numbers)}ページについて質問を生成します")

        # 各ページに対する質問を生成
        logger.info("各ページに対する質問を生成中")
        request_params = []

        for page_number in page_numbers:
            # ページごとの知識項目を取得
            page_knowhow_items = [
                item
                for item in document_reader_result.document_knowhow.knowhow_items
                if item.page == page_number
            ]

            if not page_knowhow_items:
                continue

            # ノウハウをアクションごとに整理
            action_to_knowledge = self._organize_knowledge_by_action(page_knowhow_items)

            # 整形された知識項目をYAML形式に変換
            formatted_knowledge = self._format_knowledge_as_yaml(action_to_knowledge)

            # 画像パスを取得
            image_path = document_reader_result.get_page_image_path(page_number)

            # LLMリクエストパラメータを作成
            param = self._create_question_llm_request_param(
                formatted_knowledge, document_summary, image_path, page_number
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
        questions = []
        for i, response in enumerate(responses):
            if response:
                try:
                    page_number = page_numbers[i]
                    page_questions = self._process_generated_questions(
                        response, page_number
                    )
                    questions.extend(page_questions)
                except Exception as e:
                    logger.error(
                        f"Error processing questions from page {page_numbers[i]}: {e}"
                    )
            else:
                logger.warning(f"No response from page {page_numbers[i]}. Skipping.")

        # DocumentBasedQuestionListを作成
        question_list = DocumentBasedQuestionList(
            document_summary=document_summary, questions=questions
        )

        # 選択されたページに関する情報を保存
        if target_pages is not None and hasattr(document_reader_result, "metadata"):
            question_list.document_summary += f"\n\n注: この質問リストは全{len(all_page_numbers)}ページのうち、選択された{len(page_numbers)}ページについてのみ作成されました。"

        # 結果を返す
        return DocumentReaderResult(
            document_parsed_result=document_reader_result.document_parsed_result,
            document_knowhow=document_reader_result.document_knowhow,
            document_knowhow_plain=document_reader_result.document_knowhow_plain,
            document_based_question_list=question_list,
        )

    def _create_document_summary(
        self, document_reader_result: DocumentReaderResult
    ) -> str:
        """文書から抽出された知識項目を要約する"""
        # ノウハウをアクションごとに整理
        action_to_knowledge = self._organize_knowledge_by_action(
            document_reader_result.document_knowhow.knowhow_items
        )

        # 整形された知識項目をYAML形式に変換
        formatted_knowledge = self._format_knowledge_as_yaml(action_to_knowledge)

        # LLMリクエストパラメータを作成
        param = self._create_summary_llm_request_param(formatted_knowledge)

        # LLMに要約を依頼
        summary = self.llm_service.request(param)

        return summary

    def _organize_knowledge_by_action(self, knowhow_items: list[KnowhowItem]) -> dict:
        """ノウハウをアクションごとに整理する"""
        action_to_knowledge = {}

        for item in knowhow_items[: self.max_knowhow_items]:
            if item.action not in action_to_knowledge:
                action_to_knowledge[item.action] = []

            action_to_knowledge[item.action].append(item.get_as_csv_str())

        return action_to_knowledge

    def _format_knowledge_as_yaml(self, action_to_knowledge: dict) -> str:
        """知識項目をYAML形式に整形する"""
        return yaml.dump(
            action_to_knowledge,
            allow_unicode=True,
            default_flow_style=False,
            sort_keys=False,
        )

    def _create_summary_llm_request_param(
        self, formatted_knowledge: str
    ) -> LLMRequestParam:
        """要約用のLLMリクエストパラメータを作成する"""
        # テキストコンテンツを作成
        content = [
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{formatted_knowledge}"
            )
        ]

        # メッセージを作成
        messages = [LLMMessage(role="user", content=content)]

        # リクエストパラメータを作成
        return LLMRequestParam(
            system=self.summary_system_prompt,
            messages=messages,
            model=self.model_name,
        )

    def _create_question_llm_request_param(
        self,
        formatted_knowledge: str,
        document_summary: str,
        image_path: Optional[str],
        page_number: int,
    ) -> LLMRequestParam:
        """質問生成用のLLMリクエストパラメータを作成する"""
        # コンテンツを作成
        content = []

        # 画像がある場合は追加
        if image_path:
            content.append(ImageContent(image_path=image_path))

        # 知識項目を追加
        content.append(
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{formatted_knowledge}"
            )
        )

        # 要約を追加
        content.append(TextContent(text=f"資料のサマリー:\n\n{document_summary}"))

        # ページ番号情報を追加
        content.append(TextContent(text=f"このページの番号: {page_number}"))

        # メッセージを作成
        messages = [LLMMessage(role="user", content=content)]

        # リクエストパラメータを作成
        return LLMRequestParam(
            system=self.question_system_prompt,
            messages=messages,
            model=self.model_name,
        )

    def _process_generated_questions(
        self, response: dict, page_number: int
    ) -> list[DocumentBasedQuestion]:
        """生成された質問をDocumentBasedQuestionに変換する"""
        questions = []

        # レスポンスから質問リストを取得
        # system_prompt_document_question_creator の出力形式に合わせて取得
        question_list = response.get("作成者への質問", [])
        logger.info(f"このページの質問数: {len(question_list)}")
        logger.info(
            f"このページのノウハウ獲得指針: {response.get('ノウハウ獲得指針', '')}"
        )

        for question_data in question_list:
            # DocumentBasedQuestionを作成
            try:
                question = DocumentBasedQuestion(
                    purpose=question_data.get("目的", ""),
                    content=question_data.get("質問内容", ""),
                    page_number=page_number,
                    knowledge_content=question_data.get("ノウハウ内容"),
                    category=question_data.get("カテゴリ"),
                    unclear_points=question_data.get("不明点"),
                    hypothetical_answer=question_data.get("仮説的な回答"),
                    current_understanding=question_data.get("現在の理解"),
                    document_relevance=question_data.get("資料との関連"),
                )
            except Exception as e:
                logger.error(f"Error creating DocumentBasedQuestion: {e}")
                continue

            questions.append(question)

        return questions
