from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.question_start import (
    make_question_start_asking_prompts,
    make_question_start_checking_prompts,
)
from ..prompts.shared_setting import make_interviewer_prompt

logger = get_logger(__name__)


class QuestionStartProcessor(BaseStateProcessor):
    """質問開始状態の処理"""

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        logger.info("QuestionStartProcessor.process_input: 開始")
        logger.info(f"現在のセッションインデックス: {session_data.cur_session_idx}")
        logger.info(f"現在の状態: {session_data.cur_state}")

        # 質問開始を尋ねたメッセージへの返答を取得
        # FIXME: 2025/4/2 ここで発話なしをフィルタリングしているのは、2回目以降のセッションで初回発話はAIから行うため
        # そのため初回セッションでは判定自体をskipするようになっている
        # エントリーポイント側で本来制御するべきなので（初回はステート判定を回さない）、後ほどインターフェース競合しない範囲で修正
        filtered_messages = [
            message
            for message in session_data.messages
            if (
                message.session_idx == session_data.cur_session_idx
                and message.state == session_data.cur_state
                and message.content != ""
            )
        ]

        logger.info(f"フィルタリングされたメッセージ数: {len(filtered_messages)}")

        # 返答があれば質問開始の同意が得られたか確認
        if len(filtered_messages) != 0:
            logger.info(
                "フィルタリングされたメッセージが存在します。質問開始の同意確認を行います。"
            )

            system_interviewer_prompt = make_interviewer_prompt(
                profile=session_data.user_profile
            )
            logger.info(f"ペルソナ名: {session_data.name}")

            question_start_checking_prompts = make_question_start_checking_prompts(
                messages=filtered_messages,
                n_histories=10,
            )
            logger.info("質問開始確認プロンプトを生成しました")

            param = LLMRequestParam(
                system=system_interviewer_prompt,
                messages=question_start_checking_prompts,
                model=self.get_model_name(LLMModel.GPT_4O),
            )

            logger.info("LLMリクエストを送信します")
            data = self.llm_service_adapter.request_json(param)
            logger.info(f"LLMレスポンス: {data}")

            is_question_start_allowed = data.get("is_question_start_allowed", False)
            logger.info(f"質問開始許可フラグ: {is_question_start_allowed}")

            if is_question_start_allowed:
                logger.info(
                    "質問開始の同意が得られました。QUESTIONステートに進みます。"
                )
                session_data.cur_state = DialogueState.QUESTION.value
            else:
                logger.info(
                    "質問開始の同意が得られませんでした。QUESTION_STARTステートを継続します。"
                )
        else:
            logger.info(
                "フィルタリングされたメッセージが存在しません。QUESTION_STARTステートを継続します。"
            )

        logger.info("QuestionStartProcessor.process_input: 終了")
        return {}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        dialogue_plan = session_data.get_dialogue_plan()
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        question_start_asking_prompts = make_question_start_asking_prompts(
            messages=session_data.messages,
            topic=dialogue_plan.topic,
            name=session_data.name,
            n_histories=10,
            is_twice=(
                len(session_data.messages) > 0
                and session_data.messages[-1].state == session_data.cur_state
                and session_data.messages[-1].content != ""
            ),
            session_idx=session_data.cur_session_idx,
        )

        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=question_start_asking_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)
        content = data.get("content", "")
        return UIResult(response=content)
