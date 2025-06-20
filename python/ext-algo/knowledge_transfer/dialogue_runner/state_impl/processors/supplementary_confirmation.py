from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.act_detection import make_act_detection_prompts
from ..prompts.shared_setting import make_interviewer_prompt, make_reviewer_prompt
from ..prompts.supplementary import (
    make_add_exp_prompts,
    make_deep_dive_question_prompts,
    make_supplementary_confirmation_prompts,
)

logger = get_logger(__name__)

MAX_TURN_PER_QUESTION = 2
SATISFACTION_SCORE_THRESHOLD = 3


class SupplementaryConfirmationProcessor(BaseStateProcessor):
    """補足説明がないか確認するフェーズ"""

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        """
        補足事項の確認の回答が十分か判定 & 十分で無い場合は新しい質問を生成
        """
        logger.info("補足確認の入力処理を開始します")
        filtered_messages = session_data.get_current_messages()

        # 分析実行
        verification_data, act_data = self._execute_analysis(
            session_data, filtered_messages
        )

        # 分析結果の取得
        satisfaction_score = verification_data.get("satisfaction_score", 0)
        unsatisfied_reason = verification_data.get("reason", None)
        act_type = act_data.get("content", "回答")
        is_unanswerable = act_type == "回答拒否"
        is_satisfied = satisfaction_score >= SATISFACTION_SCORE_THRESHOLD

        logger.info(
            f"満足度スコア: {satisfaction_score}, 満足度スコアの理由: {unsatisfied_reason}"
        )
        logger.info(f"検知された対話行為: {act_type}")

        # 次のステージに移動すべきか判定
        should_move_next, reason = self._should_move_to_next_stage(
            session_data, is_satisfied, is_unanswerable
        )

        if should_move_next:
            logger.info(f"{reason}ため、次のステージに移動します")
            session_data.cur_state = DialogueState.KNOWHOW_GENERATION.value
            return {}

        return {"satisfaction_score": satisfaction_score, "act_type": act_type}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        補足説明がないか確認するレスポンスを生成
        """
        logger.info("補足確認のレスポンス生成を開始します")
        session_data.last_satisfaction_score = metadata.get("satisfaction_score")

        # 深掘り質問かどうかを判定
        is_deep_dive = self._is_deep_dive_question(session_data)
        if is_deep_dive:
            act_type = metadata.get("act_type", "回答")
            response = self._generate_deep_dive_question(
                session_data=session_data,
                act_type=act_type,
            )
        else:
            logger.info("補足説明の有無を確認する質問を生成します")
            system_interviewer_prompt = make_interviewer_prompt(
                profile=session_data.user_profile
            )
            add_exp_prompts = make_add_exp_prompts(
                messages=session_data.messages,
                n_histories=6,
            )
            param = LLMRequestParam(
                system=system_interviewer_prompt,
                messages=add_exp_prompts,
                model=self.get_model_name(LLMModel.GPT_4O),
            )
            data = self.llm_service_adapter.request_json(param)
            response = data.get("content", "")

        return UIResult(response=response)

    def _is_deep_dive_question(self, session_data: SessionData) -> bool:
        """
        現在の質問が深掘り質問かどうかを判定する
        同じ質問インデックスでの対話履歴を確認
        """
        n_same_question = self._get_n_same_question(session_data)
        return n_same_question >= 1

    def _get_n_same_question(self, session_data: SessionData) -> int:
        """
        同じ質問の回数を取得する
        """
        n_same_question = len(
            [
                message
                for message in session_data.messages
                if message.state == session_data.cur_state
                and message.doc_idx == session_data.cur_doc_idx
                and message.q_idx == session_data.cur_q_idx
                and message.session_idx == session_data.cur_session_idx
                and message.role == "assistant"
            ]
        )
        return n_same_question

    def _execute_analysis(
        self, session_data: SessionData, messages: list
    ) -> tuple[Dict, Dict]:
        """
        補足事項の確認の分析を実行
        """
        logger.info("補足確認の分析を実行します")
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)

        # プロンプト作成
        supplementary_confirmation_prompts = make_supplementary_confirmation_prompts(
            messages=messages,
            n_histories=4,
            last_satisfaction_score=session_data.last_satisfaction_score,
        )
        act_prompts = make_act_detection_prompts(
            messages=messages,
            n_histories=2,
        )

        # パラメータ設定
        params = [
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=supplementary_confirmation_prompts,
                model=self.get_model_name(LLMModel.GPT_4O_MINI),
            ),
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=act_prompts,
                model=self.get_model_name(LLMModel.GPT_4O_MINI),
            ),
        ]

        # 並列でリクエスト実行
        results = self.llm_service_adapter.request_json_parallel(params=params)
        return results[0], results[1]

    def _generate_deep_dive_question(
        self, session_data: SessionData, act_type: str
    ) -> str:
        """
        深掘り質問を生成
        """
        logger.info("深掘り質問の生成を開始します")
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        deep_dive_question_prompts = make_deep_dive_question_prompts(
            messages=session_data.messages,
            user_act=act_type,
            n_histories=5,
        )

        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=deep_dive_question_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )
        data = self.llm_service_adapter.request_json(param)
        return data.get("content", "")

    def _should_move_to_next_stage(
        self, session_data: SessionData, is_satisfied: bool, is_unanswerable: bool
    ) -> tuple[bool, str]:
        """
        次のステージに移動すべきかを判定する
        """
        # ターン数のカウント
        n_same_question = self._get_n_same_question(session_data)
        logger.info(f"同じ質問の回数: {n_same_question}")
        turn_limit_reached = n_same_question >= MAX_TURN_PER_QUESTION

        should_move = turn_limit_reached or is_unanswerable or is_satisfied
        reason = (
            "質問が十分"
            if is_satisfied
            else (
                f"質問の回数が{MAX_TURN_PER_QUESTION}回以上"
                if turn_limit_reached
                else "質問がわからない/知らない"
            )
        )

        return should_move, reason
