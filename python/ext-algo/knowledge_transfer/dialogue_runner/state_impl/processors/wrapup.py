from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ..prompts.shared_setting import make_interviewer_prompt
from ..prompts.wrapup import make_wrapup_prompts

logger = get_logger(__name__)


class WrapupProcessor(BaseStateProcessor):
    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        # ループはない
        # ラップアップは必ず1回で終了する
        # TODO: ちょっと待って、とか言われた時の特別対応は考えたい
        return {}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        dialogue_plan = session_data.get_dialogue_plan()

        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        topic_based_knowhow_list = session_data.get_topic_based_knowhow(
            session_idx=session_data.cur_session_idx
        )

        # Format knowhow as a readable string
        topic_based_knowhow = ""
        for k in topic_based_knowhow_list:
            topic_based_knowhow += f"トピック: {k.topic}\n"
            topic_based_knowhow += "内容:\n"
            for item in k.content:
                topic_based_knowhow += f"- {item.knowhow}\n"
            topic_based_knowhow += "\n"
        logger.info(f"topic_based_knowhow: {topic_based_knowhow}")

        # 新しい設計により、以降のセッションは対話終了後に考えるため、final wrapupは一旦不要
        # is_final_session = (
        #     session_data.cur_session_idx == dialogue_plan.max_sessions - 1
        # )

        # if is_final_session:
        #     logger.info("最終セッションのWrapupを実施します")
        #     wrapup_prompts = make_final_wrapup_prompts(
        #         system_prompt=system_interviewer_prompt,
        #         messages=session_data.messages,
        #         topic=dialogue_plan.topic,
        #         name=session_data.name,
        #         topic_based_knowhow=topic_based_knowhow,
        #         total_sessions=dialogue_plan.max_sessions,
        #         n_histories=5,
        #     )
        # else:

        wrapup_prompts = make_wrapup_prompts(
            messages=session_data.messages,
            topic=dialogue_plan.topic,
            name=session_data.name,
            topic_based_knowhow=topic_based_knowhow,
            n_histories=5,
        )

        # Create LLM request
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=wrapup_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)
        content = "\n".join(data.values())
        session_data.is_completed = True
        return UIResult(response=content, is_finished=True)
