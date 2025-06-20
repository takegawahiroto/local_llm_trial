from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.side_story import (
    make_side_story_flexible_interviewer_prompts,
    make_side_story_flexible_message_prompts,
    make_side_story_status_check_prompts,
)
from ..prompts.shared_setting import (
    make_reviewer_prompt,
    make_interviewer_prompt
)
from ..prompts.knowhow_generation import (
    make_knowhow_generation_prompts,
    make_knowhow_modification_prompts
)


logger = get_logger(__name__)


class SideStoryProcessor(BaseStateProcessor):
    """脱線した話題"""

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        logger.info("Processing side story input")

        # SIDE_STORYのメッセージを取得
        side_story_messages = [
            message for message in session_data.messages
            if message.session_idx == session_data.cur_session_idx
                and message.state == DialogueState.SIDE_STORY.value
                and message.side_story_idx is not None 
                and message.side_story_idx == session_data.cur_side_story_idx
        ][-4:]

        # 初期状態では何も処理しない
        if len(side_story_messages) == 0:
            return {}
        
        # 返答があれば提案した話題の開始の同意が得られたか確認
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        side_story_status_check_prompts = make_side_story_status_check_prompts(
            messages=side_story_messages,
        )
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=side_story_status_check_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)

        assistant_messages = [message for message in side_story_messages if message.role == "assistant"]
        assistant_last_message = assistant_messages[-1] if len(assistant_messages) > 0 else None
        is_displayed_last = (assistant_last_message.display_text is not None and assistant_last_message.display_text.strip() != "" 
                             if assistant_last_message is not None else False)

        should_continue = data.get("should_continue", True)

        # 状態遷移の処理
        if (not should_continue or session_data.side_story_list[-1].remaining_turns <= 0) and is_displayed_last: # 3ターン超過でハードストップ
            
            # 脱線した話題を継続するかどうかの確認を行う
            logger.info("脱線した話題を止めて、まとめを行って、資料の話題に戻ります。")
            self.move_to_next_state(session_data)

        return {}


    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        
        session_data.side_story_list[-1].remaining_turns -= 1
        remaining_turns = max(session_data.side_story_list[-1].remaining_turns, 0)
        logger.info(f"残りターン数: {remaining_turns}")

        latest_qa_messages = [
            message for message in session_data.messages
            if message.session_idx == session_data.cur_session_idx
                and message.state == DialogueState.QUESTION.value
                and (message.q_idx is not None and message.q_idx == session_data.cur_q_idx)
                and (message.doc_idx is not None and message.doc_idx == session_data.cur_doc_idx)
        ]

        side_story_messages = [
            message for message in session_data.messages
            if message.session_idx == session_data.cur_session_idx
                and message.state == DialogueState.SIDE_STORY.value
                and (message.side_story_idx is not None and message.side_story_idx == session_data.cur_side_story_idx)
        ]

        latest_messages = latest_qa_messages[-2:] + side_story_messages
        knowhow_messages = latest_qa_messages + side_story_messages

        # system_interviewer_prompt = make_interviewer_prompt(profile=session_data.user_profile)
        system_interviewer_prompt = make_side_story_flexible_interviewer_prompts(
            dialogue_plan=session_data.dialogue_plan
        )

        side_story_message_prompts = make_side_story_flexible_message_prompts(
            messages=latest_messages,
            remaining_turns=remaining_turns,
        )

        param_message = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=side_story_message_prompts,
            # model=self.get_model_name(LLMModel.GPT_4O), 
            model=self.get_model_name(LLMModel.GPT_4_1),
        )

        assistant_messages = [message for message in side_story_messages if message.role == "assistant"]
        assistant_last_message = assistant_messages[-1] if len(assistant_messages) > 0 else None
        last_display_text = assistant_last_message.display_text if assistant_last_message is not None else None

        if last_display_text is not None and last_display_text.strip() != "":
            logger.info(f"last_display_text: {last_display_text}")
            modification_request = session_data.get_current_messages()[-1]
            param_knowhow_generation = LLMRequestParam(
                system=make_reviewer_prompt(name=""),
                messages=make_knowhow_modification_prompts(
                    messages=[modification_request],
                    knowhow_str=last_display_text,
                    n_histories=2,
                    knowhow_format="topic"
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            )
        else:
            param_knowhow_generation = LLMRequestParam(
                system=make_reviewer_prompt(name=""),
                messages=make_knowhow_generation_prompts(
                    messages=knowhow_messages,
                    question_contents=[],
                    n_histories=len(knowhow_messages),
                    knowhow_format="topic"
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            )


        params = [
            param_message,
            param_knowhow_generation,
        ]

        data_list = self.llm_service_adapter.request_json_parallel(params)

        data_message = data_list[0]
        data_knowhow = data_list[1]

        is_display_text_required = data_message.get("display_text", {}).get("is_required", False)
        generated_dialogue = data_message.get("generated_dialogue", [])
        message = generated_dialogue[0].get("content", "")
        logger.info(data_message)

        data_knowhow_list = data_knowhow.get("知識", [])
        logger.info(f"data_knowhow_list: {data_knowhow_list}")

        knowhow_list = session_data.dict_to_topic_based_knowhow(data_knowhow_list)
        session_data.side_story_list[-1].knowhow_list = knowhow_list
    
        if is_display_text_required or session_data.side_story_list[-1].remaining_turns <= 0:
            display_text = session_data.get_current_session_side_story_knowhow_as_str()
            return UIResult(response=message, display_text=display_text)
        else:
            return UIResult(response=message)
        

    def move_to_next_state(self, session_data: SessionData) -> None:

        dialogue_plan = session_data.get_dialogue_plan()
        current_page = dialogue_plan.get_page_name_from_doc_idx(
            session_idx=session_data.cur_session_idx,
            doc_idx=session_data.cur_doc_idx,
        )
        
        if session_data.cur_q_idx + 1 >= len(dialogue_plan.get_questions_by_page(session_idx=session_data.cur_session_idx, page_name=current_page)):
            if session_data.cur_doc_idx + 1 >= len(session_data.get_dialogue_plan().get_page_list(session_idx=session_data.cur_session_idx)):
                session_data.cur_doc_idx = None
                session_data.cur_q_idx = None
                session_data.cur_state = DialogueState.EXPERT_STORY_START.value
            else:
                session_data.cur_doc_idx += 1
                session_data.cur_q_idx = 0
                session_data.cur_state = DialogueState.QUESTION.value
        else:
            session_data.cur_q_idx += 1
            session_data.cur_state = DialogueState.QUESTION.value

    def is_summary_displayed_last(self, session_data: SessionData) -> None:
        assistant_last_message = [
            message for message in session_data.messages
            if message.session_idx == session_data.cur_session_idx
                and message.state == DialogueState.SIDE_STORY.value
                and (message.side_story_idx is not None and message.side_story_idx == session_data.cur_side_story_idx)
                and message.role == "assistant"
        ][-1]

        return (assistant_last_message.display_text is not None) and (assistant_last_message.display_text.strip() != "")
        
        