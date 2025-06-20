from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.expert_story_start import (
    make_expert_story_start_asking_prompts,
    make_expert_story_start_checking_prompts,
)
from ..prompts.shared_setting import make_interviewer_prompt

logger = get_logger(__name__)


class ExpertStoryStartProcessor(BaseStateProcessor):
    """経験談開始状態の処理"""

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        logger.info("Processing expert story start input")

        # 経験談開始を尋ねたメッセージへの返答を取得
        filtered_messages = [
            message
            for message in session_data.messages
            if (
                message.session_idx == session_data.cur_session_idx
                and message.state == session_data.cur_state
                and message.content != ""
            )
        ]

        # 初期状態では何も処理しない
        if len(filtered_messages) == 0:
            return {}

        # 返答があれば経験談開始の同意が得られたか確認
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        expert_story_start_checking_prompts = make_expert_story_start_checking_prompts(
            messages=filtered_messages,
            n_histories=10,
        )
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=expert_story_start_checking_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)
        is_expert_story_start_allowed = data.get("is_expert_story_start_allowed", None)
        reason = data.get("reason", "")
        logger.info(
            f"経験談開始の許可: {is_expert_story_start_allowed}, 理由: {reason}"
        )

        # 状態遷移の処理
        if is_expert_story_start_allowed is True:
            logger.info("経験談開始を許可されたので、経験談フェーズに進む")
            session_data.cur_state = DialogueState.EXPERT_STORY.value
        elif is_expert_story_start_allowed is False:
            logger.info("経験談開始を拒否されたので、終了フェーズに進む")
            session_data.cur_state = DialogueState.WRAPUP.value
        else:
            logger.info("経験談開始許可が不明瞭なため、再度質問する")
            session_data.cur_state = DialogueState.EXPERT_STORY_START.value

        return {}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        dialogue_plan = session_data.get_dialogue_plan()
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        expert_story_start_asking_prompts = make_expert_story_start_asking_prompts(
            messages=session_data.messages,
            topic=dialogue_plan.topic,
            name=session_data.name,
            n_histories=10,
        )

        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=expert_story_start_asking_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)
        content = data.get("content", "")
        return UIResult(response=content)
