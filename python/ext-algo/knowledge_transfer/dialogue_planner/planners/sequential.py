from ...core.dialogue_plan import DialoguePlan, SessionDocumentBasedQuestion
from ...core.document_based_question import DocumentBasedQuestion
from ...core.session_data import SessionData
from ...core.utils.session_data_analyzer import SessionDataAnalyzerImpl
from ...services.llm_v2 import LLMMessage, LLMRequestParam, LLMServiceAdapter
from ...utils.logger import get_logger
from ..prompts.sequential import (
    SEQUENTIAL_PLANNING_PROMPT,
    USER_PROMPT_TEMPLATE,
    SequentialPlanResponse,
)
from .base import BaseSequentialPlanner

logger = get_logger(__name__)


class LLMSequentialPlanner(BaseSequentialPlanner):
    """
    既存のセッションデータをもとに、次回以降の対話プランをLLMで立案するモジュール
    - 以下の二つのタイミングで、質問リストの更新がトリガーされる
        1. （自動）対話の終了後、自動で次の対話プランが考案される（start_pageは自動で設定）
        2. （手動）ユーザーが、GUIから次回の対話セッションのページ開始点を選択する（start_pageはユーザーから指定あり）
    """

    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        max_num_questions_per_session: int = 3,
    ):
        self.llm_service = llm_service
        self.model_name = model_name
        self.max_num_questions_per_session = max_num_questions_per_session
        self.session_data_analyzer = SessionDataAnalyzerImpl(
            llm_service=self.llm_service, model=self.model_name
        )
        logger.info("LLMSequentialPlanner initialized with model: %s", model_name)

    def create_plan(
        self, session_data: SessionData, start_page: int | None = None
    ) -> DialoguePlan:
        """
        既存のセッションデータをもとに次回の対話プランを生成する

        Args:
            session_data: これまでの対話履歴や進捗を含むセッションデータ
            start_page: 対話計画を開始するページ番号

        Returns:
            DialoguePlan: 新たな対話プラン
        """
        next_session_plan = self._generate_next_session_plan(session_data, start_page)
        return next_session_plan

    def _generate_next_session_plan(
        self,
        session_data: SessionData,
        start_page: int | None,
    ) -> DialoguePlan:
        """
        次回の対話計画を生成する

        Args:
            session_data: これまでの対話履歴や進捗を含むセッションデータ
            start_page: 対話計画を開始するページ番号（ユーザー指定がある場合）

        Returns:
            DialoguePlan: 次回の対話計画
        """
        logger.info("次回セッション計画作成処理を開始")

        # 未使用の質問を取得
        unused_questions = session_data.get_unused_questions(start_page=start_page)
        logger.info("未使用の質問数: %d", len(unused_questions))
        if not unused_questions:
            logger.warning("未使用の質問がありません。現在の計画をコピーして返します。")
            return session_data.dialogue_plan.model_copy()

        # 前回までのセッション分析を取得
        logger.info("前回までのセッション分析を行います")
        previous_sessions_analysis = self.session_data_analyzer.analyze(session_data)
        logger.debug("セッション分析結果: %s", previous_sessions_analysis)

        # ドキュメントの概要情報を構築
        document_summary = f"ドキュメント名: {session_data.dialogue_plan.document_name}"
        if hasattr(session_data, "document_summary") and session_data.document_summary:
            document_summary += f"\n{session_data.document_summary}"

        # 質問リストをテキスト化
        questions_text = self._format_questions_for_llm(unused_questions, start_page)
        logger.debug("LLM用質問テキスト生成完了 (長さ: %d文字)", len(questions_text))

        # ユーザープロンプトを準備
        start_page_text = (
            f"p.{start_page}" if start_page else "(開始ページの指定はありません)"
        )
        user_prompt = USER_PROMPT_TEMPLATE.format(
            document_summary=document_summary,
            previous_sessions_analysis=previous_sessions_analysis,
            questions_list=questions_text,
            start_page=start_page_text,
        )
        logger.debug("対話計画のユーザープロンプト: %s", user_prompt)

        # システムプロンプトを準備
        system_prompt = SEQUENTIAL_PLANNING_PROMPT.format(
            questions_per_session=self.max_num_questions_per_session,
            time_limit_minutes=15,  # 固定値として設定
        )

        # LLMリクエストパラメータを準備
        param = LLMRequestParam(
            model=self.model_name,
            system=system_prompt,
            messages=[LLMMessage(role="user", content=user_prompt)],
        )

        # LLMにリクエストを送信
        logger.info("LLMに次回セッション計画のリクエストを送信")
        response_json = self.llm_service.request_json(param)

        # 次回セッション計画を構築
        next_session_plan = session_data.dialogue_plan.model_copy()
        next_session_idx = session_data.next_active_session_idx
        logger.info(
            f"次のアクティブなセッションidx: {next_session_idx} を対象に、対話プランを構築します。"
        )

        if response_json:
            try:
                response = SequentialPlanResponse.model_validate(response_json)
                selected_questions = self._extract_selected_questions_from_response(
                    response, unused_questions, next_session_idx
                )

                # 既存の質問リストのうち、next_session_idxに該当するものとそれ以外を分離
                questions_for_next_session = [
                    q
                    for q in next_session_plan.questions
                    if q.session_idx == next_session_idx
                ]
                questions_other_sessions = [
                    q
                    for q in next_session_plan.questions
                    if q.session_idx != next_session_idx
                ]

                logger.info(
                    f"[差分確認] 既存の質問（session_idx={next_session_idx}）: "
                )
                for q in questions_for_next_session:
                    logger.info(
                        f"  - セッションID: {q.session_idx}, 質問ID: {q.id}, ページ: {q.page_number}, 内容: {q.content[:30]}{'...' if len(q.content) > 30 else ''}"
                    )

                logger.info(f"[差分確認] 既存の質問（その他session）: ")
                for q in questions_other_sessions:
                    logger.info(
                        f"  - セッションID: {q.session_idx}, 質問ID: {q.id}, ページ: {q.page_number}, 内容: {q.content[:30]}{'...' if len(q.content) > 30 else ''}"
                    )

                logger.info(
                    f"[差分確認] LLM選択の新しい質問（session_idx={next_session_idx}, 開始ページ={start_page}）: "
                )
                for q in selected_questions:
                    logger.info(
                        f"  - セッションID: {q.session_idx}, 質問ID: {q.id}, ページ: {q.page_number}, 内容: {q.content[:30]}{'...' if len(q.content) > 30 else ''}"
                    )

                if selected_questions:
                    # next_session_idxに該当する質問をLLM選択で置き換え
                    new_questions = questions_other_sessions + selected_questions
                    new_questions = sorted(
                        new_questions, key=lambda x: (x.session_idx, x.page_number)
                    )
                    logger.info(
                        f"[差分確認] 新しい質問リスト（session_idx順, page_number順）: "
                    )
                    for q in new_questions:
                        logger.info(
                            f"  - セッションID: {q.session_idx}, 質問ID: {q.id}, ページ: {q.page_number}, 内容: {q.content[:30]}{'...' if len(q.content) > 30 else ''}"
                        )
                    # 置き換え後の質問リストをセット
                    next_session_plan.questions = new_questions
                else:
                    logger.warning(
                        "LLMから選択された質問が空です。既存の質問リストは変更しません。"
                    )

                # sequential_planメタデータの更新
                next_session_plan.metadata["sequential_plan"] = {
                    "session_number": response.next_session_plan.session_number,
                    "goal": response.next_session_plan.goal,
                    "page_range": response.next_session_plan.page_range,
                    "reasoning_process": response.reasoning_process.to_text(),
                }

            except Exception as e:
                logger.error(f"LLMレスポンスの解析に失敗しました: {e}")
        else:
            logger.error("LLMからの応答が不正です")

        logger.info("次回セッション計画作成完了")
        return next_session_plan

    def _format_questions_for_llm(
        self, questions: list[DocumentBasedQuestion], start_page: int | None = None
    ) -> str:
        """
        質問リストをLLM用のテキスト形式に変換

        Args:
            questions: 質問リスト
            start_page: 開始ページ番号（指定がある場合）

        Returns:
            str: LLM用のフォーマットされた質問テキスト
        """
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

    def _extract_selected_questions_from_response(
        self,
        response: SequentialPlanResponse,
        all_questions: list[DocumentBasedQuestion],
        session_idx: int,
    ) -> list[SessionDocumentBasedQuestion]:
        """
        レスポンスから選択された質問を抽出する

        Args:
            response: LLMからのレスポンス
            all_questions: 全質問リスト

        Returns:
            list[SessionDocumentBasedQuestion]: 選択された質問リスト
        """
        selected: list[SessionDocumentBasedQuestion] = []

        logger.info(f"セッション {session_idx} の質問を処理中")
        session_question_count = 0

        for question_plan in response.next_session_plan.questions:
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
                if question_plan.strategic_value:
                    session_question.metadata["strategic_value"] = (
                        question_plan.strategic_value
                    )
                if question_plan.expected_outcome:
                    session_question.metadata["expected_outcome"] = (
                        question_plan.expected_outcome
                    )
                if question_plan.duplication_check:
                    session_question.metadata["duplication_check"] = (
                        question_plan.duplication_check
                    )

                selected.append(session_question)
                session_question_count += 1
            else:
                logger.warning(
                    f"無効な質問ID: {question_id} (全質問数: {len(all_questions)})"
                )

        logger.info(
            f"セッション {session_idx} の計画完了: {session_question_count} 個の質問を選択"
        )

        return selected
