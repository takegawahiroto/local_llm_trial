from typing import Any

from ...core.dialogue_plan import DialoguePlan, SessionDocumentBasedQuestion
from ...core.document import DocumentReaderResult
from ...core.document_based_question import DocumentBasedQuestion
from ...services.llm_v2 import LLMMessage, LLMRequestParam, LLMServiceAdapter
from ...utils.logger import get_logger
from ..prompts.initial import MULTI_SESSION_PLANNING_PROMPT, MultiSessionPlanResponse
from .base import BaseInitialPlanner

logger = get_logger(__name__)


class LLMInitialPlanner(BaseInitialPlanner):
    """
    LLMでドキュメントアップロード時の初回対話プランを生成するモジュール
    まだセッションデータがない状態でのデフォルトの複数セッション分の対話プラン作成を担当する
    """

    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        max_sessions: int = 5,
        max_num_questions_per_session: int = 3,
    ):
        self.llm_service = llm_service
        self.model_name = model_name
        self.max_sessions = max_sessions
        self.max_num_questions_per_session = max_num_questions_per_session
        logger.info("LLMInitialPlanner initialized with model: %s", model_name)

    def create_plan(self, document_reader_result: DocumentReaderResult) -> DialoguePlan:
        dialogue_plan = self._init_dialogue_plan(document_reader_result)
        selected_questions, metadata = self._plan_multiple_sessions(
            document_reader_result,
            questions_per_session=self.max_num_questions_per_session,
        )
        if selected_questions:
            self._set_selected_questions(
                dialogue_plan, selected_questions, document_reader_result
            )
        dialogue_plan.metadata["multi_session_metadata"] = metadata
        return dialogue_plan

    def _init_dialogue_plan(
        self, document_reader_result: DocumentReaderResult
    ) -> DialoguePlan:
        dialogue_plan = DialoguePlan(
            topic="ドキュメントの内容に関する対話",
            document_name=document_reader_result.doc_name,
            questions=[],
            persona_questions=[],
            knowhow_items=[],
        )
        dialogue_plan.set_default_persona_questions()
        return dialogue_plan

    def _set_selected_questions(
        self,
        dialogue_plan: DialoguePlan,
        selected_questions: list[SessionDocumentBasedQuestion],
        document_reader_result: DocumentReaderResult,
    ):
        dialogue_plan.questions.extend(selected_questions)

        # 質問に関連するページのノウハウを収集して追加
        # TODO: 手動同期が必要な設計はよくないので、SessionData内で参照する形式にする
        if document_reader_result.document_knowhow:
            page_numbers = {q.page_number for q in selected_questions}
            for page_number in page_numbers:
                page_knowhow_items = (
                    document_reader_result.document_knowhow.get_page_knowhows(
                        page_number
                    )
                )
                dialogue_plan.knowhow_items.extend(page_knowhow_items)

    def _plan_multiple_sessions(
        self,
        document_reader_result: DocumentReaderResult,
        questions_per_session: int = 3,
    ) -> tuple[list[SessionDocumentBasedQuestion], dict[str, Any]]:
        """
        複数セッション分の質問計画を一度に立案する

        Args:
            document_reader_result: ドキュメント読み取り結果
            questions_per_session: 各セッションの質問数

        Returns:
            セッションごとの質問リストと、計画に関するメタデータ
        """
        logger.info(
            "複数セッション計画処理を開始 (questions_per_session=%d)",
            questions_per_session,
        )

        # 全質問を取得
        if document_reader_result.document_based_question_list:
            all_questions = (
                document_reader_result.document_based_question_list.questions
            )
        else:
            raise ValueError("ドキュメントに質問が含まれていません")

        logger.info("ドキュメントから %d 個の質問を取得", len(all_questions))

        # ドキュメントの概要情報を構築
        document_summary = document_reader_result.document_knowhow_summary
        logger.debug("ドキュメント概要: %s", document_summary)

        # 質問リストをテキスト化
        questions_text = self._format_questions_for_llm(all_questions)
        logger.debug("LLM用質問テキスト生成完了 (長さ: %d文字)", len(questions_text))

        # プロンプトを準備
        formatted_prompt = MULTI_SESSION_PLANNING_PROMPT.format(
            document_summary=document_summary,
            questions_per_session=questions_per_session,
            time_limit_minutes=15,
            max_sessions=self.max_sessions,
        )
        logger.debug("プロンプト: %s", formatted_prompt)
        param = LLMRequestParam(
            model=self.model_name,
            system=formatted_prompt,
            messages=[LLMMessage(role="user", content=questions_text)],
        )
        response_json = self.llm_service.request_json(param)

        metadata: dict[str, Any] = {}
        selected_questions: list[SessionDocumentBasedQuestion] = []

        if response_json:
            try:
                response = MultiSessionPlanResponse.model_validate(response_json)
                metadata = self._extract_metadata_from_response(response)
                selected_questions = self._extract_selected_questions_from_response(
                    response, all_questions
                )
            except Exception as e:
                logger.error(f"LLMレスポンスの解析に失敗しました: {e}")
        else:
            logger.error("LLMからの応答が不正です")

        logger.info(f"複数セッション計画完了: {len(selected_questions)} 個の質問を選択")
        return selected_questions, metadata

    def _extract_metadata_from_response(
        self, response: MultiSessionPlanResponse
    ) -> dict[str, Any]:
        """レスポンスからメタデータを抽出する"""
        metadata: dict[str, Any] = {}

        if response.overall_plan:
            metadata["overall_plan"] = response.overall_plan

        if response.planning_rationale:
            metadata["planning_rationale"] = response.planning_rationale

        # セッションごとのメタデータ
        for session_idx, session in enumerate(response.sessions):
            session_key = f"session_{session_idx+1}"
            metadata[session_key] = {}

            if session.goal:
                metadata[session_key]["goal"] = session.goal

            if session.page_range:
                metadata[session_key]["page_range"] = session.page_range

        return metadata

    def _extract_selected_questions_from_response(
        self,
        response: MultiSessionPlanResponse,
        all_questions: list[DocumentBasedQuestion],
    ) -> list[SessionDocumentBasedQuestion]:
        """レスポンスから選択された質問を抽出する"""
        selected: list[SessionDocumentBasedQuestion] = []

        for session_idx, session in enumerate(response.sessions):
            if session_idx >= self.max_sessions:
                logger.warning(
                    f"計画されたセッション数({len(response.sessions)})が上限({self.max_sessions})を超えています"
                )
                break

            session_question_count = 0
            logger.info(f"セッション {session_idx + 1} の質問を処理中")

            for question_plan in session.questions:
                question_id = question_plan.question_id

                if 0 <= question_id < len(all_questions):
                    original_question = all_questions[question_id]
                    logger.debug(
                        f"質問ID {question_id} を処理中: {original_question.content[:30]}..."
                    )
                    session_question = (
                        SessionDocumentBasedQuestion.from_document_based_question(
                            original_question, session_idx
                        )
                    )
                    selected.append(session_question)
                    session_question_count += 1
                else:
                    logger.warning(
                        f"無効な質問ID: {question_id} (全質問数: {len(all_questions)})"
                    )

            logger.info(
                f"セッション {session_idx + 1} の計画完了: {session_question_count} 個の質問を選択"
            )

        return selected

    def _format_questions_for_llm(self, questions: list[DocumentBasedQuestion]) -> str:
        """質問リストをLLM用のテキスト形式に変換"""
        # TODO: これらの処理をcoreに移動できないか
        logger.debug("質問リストのLLM用テキスト変換開始 (質問数: %d)", len(questions))
        formatted_questions = []

        for i, q in enumerate(questions):
            # 質問の詳細情報を構築
            question_details = f"""## 質問ID: {i}
## ページ番号: {q.page_number}
## カテゴリ: {q.category or "未分類"}
## 質問内容: {q.content}
## 現在の理解度: {q.current_understanding or "不明"}
## 質問の目的: {q.purpose or "不明"}
"""
            formatted_questions.append(question_details)

        result = "\n---\n".join(formatted_questions)
        logger.debug("質問リストのLLM用テキスト変換完了")
        return result
