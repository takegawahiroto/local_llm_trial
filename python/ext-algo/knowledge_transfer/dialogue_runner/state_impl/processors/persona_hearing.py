from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.persona_hearing import (
    make_persona_getting_prompts,
    make_persona_hearing_prompts,
)
from ..prompts.shared_setting import make_interviewer_prompt

logger = get_logger(__name__)


class PersonaHearingProcessor(BaseStateProcessor):
    """ペルソナ情報収集状態の処理"""

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        self._initialize_persona_info(session_data)
        data = self._request_persona_data(session_data)
        if not data:
            return {}

        is_completed = self._update_persona_info(session_data, data)
        if is_completed:
            # FIXME: 各所にステート遷移ロジックが分散、直すべき
            # session_data.cur_state = DialogueState.QUESTION_START.value
            session_data.cur_state = DialogueState.GOAL_AGREEMENT.value
        return {}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        dialogue_plan = session_data.get_dialogue_plan()
        question_list = [v.question for v in dialogue_plan.persona_questions]
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        persona_hearing_prompts = make_persona_hearing_prompts(
            question_list=question_list,
            messages=session_data.messages,
            n_histories=10,
        )
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=persona_hearing_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)
        content = data.get("content", "")
        return UIResult(response=content)

    def _initialize_persona_info(self, session_data: SessionData) -> None:
        """ペルソナ情報の初期構造を作成"""
        dialogue_plan = session_data.get_dialogue_plan()
        for q in dialogue_plan.persona_questions:
            if q.key not in session_data.persona_info:
                session_data.persona_info[q.key] = {
                    "extract_info": q.extract_info,
                    "value": None,
                    "session_idx": q.session_idx,
                }

    def _request_persona_data(self, session_data: SessionData) -> Dict[str, Any]:
        """LLMからペルソナ情報を取得"""
        system_prompt = make_interviewer_prompt(profile=session_data.user_profile)

        persona_info_pairs = [
            (key, value["extract_info"])
            for key, value in session_data.persona_info.items()
        ]

        prompts = make_persona_getting_prompts(
            messages=session_data.messages,
            persona_info=persona_info_pairs,
            n_histories=10,
        )

        param = LLMRequestParam(
            system=system_prompt,
            messages=prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        return self.llm_service_adapter.request_json(param)

    def _update_persona_info(
        self, session_data: SessionData, data: Dict[str, Any]
    ) -> bool:
        """ペルソナ情報を更新し、完了状態を返す"""
        is_completed = True
        for key, value in data.items():
            if value is not None:
                session_data.persona_info[key]["value"] = value
            else:
                is_completed = False
        return is_completed
