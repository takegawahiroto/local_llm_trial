from typing import Any, Dict, List, Tuple

from ....core.chat_ui import UIResult
from ....core.dialogue_plan import DialoguePlan
from ....core.session_data import SessionData, SideStory
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.act_detection import (
    act_type_list,
    make_act_detection_prompts,
    make_answer_attitude_prompts,
    make_side_story_prompts,
)
from ..prompts.deep_dive_question import (
    make_deep_dive_question_prompts,
    make_extracted_knowhow_str,
    make_knowhow_extraction_prompts,
)
from ..prompts.question import make_question_prompts
from ..prompts.shared_setting import make_interviewer_prompt, make_reviewer_prompt

logger = get_logger(__name__)

# 深掘り質問の最大ターン数
MAX_TURN_PER_QUESTION = 4
MAX_SIDE_STORY_COUNTS = 3

class QuestionProcessor(BaseStateProcessor):
    """質問状態の処理（初回質問と深掘り質問を含む）"""

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        """
        質問に対する回答の処理
        内部で深掘り質問の判定と処理を行う
        """
        # 現在の質問状態の情報を取得
        dialogue_plan, current_page, current_question, knowhow_context = (
            self._get_current_question_info(session_data)
        )
        filtered_messages = session_data.get_current_messages()

        # 分析実行
        knowhow_data, act_data, answer_attitude_data, side_story_data = self._execute_analysis(
            session_data, filtered_messages, current_question, knowhow_context
        )

        # 抽出されたノウハウの文字列化
        extracted_knowhow_str = knowhow_data.get("knowhow_str", "")

        # 対話行為の結果を取得
        act_type = act_data.get("content", "回答")
        is_unanswerable = act_type == "回答拒否"
        is_satisfied = knowhow_data.get("transition_ready", False)
        transition_reason = knowhow_data.get("transition_reason", "")

        # 回答態度の結果を取得
        answer_attitude = answer_attitude_data.get("answer_attitude", "neutral")
        logger.info(f"回答態度: {answer_attitude}")

        # 脱線した話題の結果を取得
        is_side_story = side_story_data.get("is_side_story", False)
        logger.info(f"話題を脱線させるか: {is_side_story}")
        logger.info(f"脱線の判断の理由: {side_story_data.get('reason', '')}")

        should_move_next, reason = self._should_move_to_next_question(
            session_data, is_satisfied, is_unanswerable
        )
        logger.info(f"検知された対話行為: {act_type}")
        logger.info(f"遷移判断の理由: {transition_reason}")

        cur_side_story_list = [ side_story for side_story in session_data.side_story_list if side_story.session_idx == session_data.cur_session_idx ]

        if is_side_story and len(cur_side_story_list) < MAX_SIDE_STORY_COUNTS:
            logger.info(f"脱線した話題に移動します")
            side_story_topic = side_story_data.get("topic", "")
            logger.info(f"脱線した話題: {side_story_topic}")    
            self._move_to_side_story(session_data, side_story_topic, dialogue_plan, current_page)
            
        elif should_move_next:
            logger.info(f"{reason}ため、次の質問に移動します")
            self._move_to_next_question(session_data, dialogue_plan, current_page)

        return {
            "act_type": act_type,
            "extracted_knowhow_str": extracted_knowhow_str,
            "answer_attitude": answer_attitude,
        }

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        質問の生成（初回質問or深掘り質問）
        """
        # メタデータから深掘り質問かどうかを判断
        is_deep_dive = self._is_deep_dive_question(session_data)

        if not is_deep_dive:
            # 初回質問の生成
            return self._generate_initial_question(session_data, metadata)
        else:
            # 深掘り質問の生成
            return self._generate_deep_dive_question(session_data, metadata)

    def _is_deep_dive_question(self, session_data: SessionData) -> bool:
        """
        現在の質問が深掘り質問かどうかを判定する
        同じ質問インデックスでの対話履歴を確認
        """
        n_same_question = self._get_n_same_question(session_data)
        return n_same_question >= 1

    def _generate_initial_question(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        初回質問の生成
        """
        logger.info("初回質問の生成を行います")
        logger.info(f"metadata: {metadata}")

        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        dialogue_plan, current_page, current_question, knowhow_context = (
            self._get_current_question_info(session_data)
        )

        # FIXME: ここも前のステートの設定に依存しているので中央にロジック寄せたい
        is_first_question = len(session_data.messages) <= 1 or (
            session_data.messages[-1].state == DialogueState.GOAL_AGREEMENT
        )
        is_same_page = len(session_data.messages) <= 1 or (
            session_data.messages[-1].doc_idx == session_data.cur_doc_idx
        )
        question_prompts = make_question_prompts(
            question_context=current_question.to_text(
                exclude=["id", "session_idx", "category", "document_relevance"]
            ),
            messages=session_data.messages,
            document_info_str=dialogue_plan.document_name,
            document_detail_str=current_page,
            is_first_question=is_first_question,
            is_same_page=is_same_page,
            knowhow_context=knowhow_context,
        )

        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=question_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )
        data = self.llm_service_adapter.request_json(param)
        content = data.get("content", "")
        return UIResult(response=content)

    def _generate_deep_dive_question(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        深掘り質問の生成
        """
        logger.info("深掘り質問の生成を行います")
        logger.info(f"metadata: {metadata}")

        # 現在の質問情報を取得
        _, _, current_question, knowhow_context = self._get_current_question_info(
            session_data
        )

        # メタデータから必要な情報を取得
        act_type = metadata.get("act_type", None)
        if act_type not in act_type_list:
            act_type = "その他"
        extracted_knowhow_str = metadata.get("extracted_knowhow_str", "")
        answer_attitude = metadata.get("answer_attitude", "neutral")

        # 質問の目的を取得
        goals = []
        if hasattr(current_question, "purpose"):
            goals.append(current_question.purpose)

        # 深掘り質問を生成
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        filtered_messages = [
            message
            for message in session_data.messages
            if message.state == DialogueState.QUESTION.value
            and message.doc_idx == session_data.cur_doc_idx
            and message.q_idx == session_data.cur_q_idx
            and message.session_idx == session_data.cur_session_idx
        ]

        # 質問生成プロンプト作成
        prompts = make_deep_dive_question_prompts(
            goal_list=goals,
            question_context=current_question.to_text(
                exclude=[
                    "id",
                    "session_idx",
                    "category",
                    "document_relevance",
                    "hypothetical_answer",
                ]
            ),
            messages=filtered_messages,
            user_act=act_type,
            n_histories=5,
            knowledge_context=knowhow_context,
            extracted_knowhow=extracted_knowhow_str,
            answer_attitude=answer_attitude,
        )

        # LLMリクエスト実行
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )
        result = self.llm_service_adapter.request_json(param)

        return UIResult(response=result.get("content", ""))

    def _get_current_question_info(self, session_data: SessionData):
        """
        現在の質問に関する情報を取得する

        Args:
            session_data: セッションデータ

        Returns:
            Tuple: 対話計画、現在のページ、質問リスト、現在の質問、知識コンテキスト
        """

        # TODO: ここの実装もそろそろChatbot的で硬直的なのでスキーマに手を加えたい
        dialogue_plan = session_data.get_dialogue_plan()
        current_page = dialogue_plan.get_page_name_from_doc_idx(
            session_idx=session_data.cur_session_idx,
            doc_idx=session_data.cur_doc_idx,
        )
        q_list = dialogue_plan.get_questions_by_page(
            session_idx=session_data.cur_session_idx, page_name=current_page
        )

        q_idx = session_data.cur_q_idx
        if q_idx is None:
            raise ValueError("q_idxがNoneです")

        current_question = q_list[q_idx]
        knowhow_context = dialogue_plan.get_knowhow_by_page(
            page_name=current_page, output_type="str"
        )

        return dialogue_plan, current_page, current_question, knowhow_context

    def _execute_analysis(
        self,
        session_data: SessionData,
        messages: List,
        current_question: Any,
        knowhow_context: str,
    ) -> Tuple[Dict, Dict, Dict, Dict]:
        """
        ノウハウ抽出と対話行為分類の分析を実行
        """
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)

        # プロンプト作成
        knowhow_prompts = make_knowhow_extraction_prompts(
            messages=messages,
            question_context=current_question.to_text(),
            knowledge_context=knowhow_context,
            n_histories=20,
        )
        act_prompts = make_act_detection_prompts(
            messages=messages,
            n_histories=2,
        )
        answer_attitude_prompts = make_answer_attitude_prompts(
            messages=messages,
            n_histories=2,
        )
        side_story_prompts = make_side_story_prompts(
            messages=messages,
            n_histories=2,
        )

        # パラメータ設定
        params = [
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=knowhow_prompts,
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=act_prompts,
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=answer_attitude_prompts,
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=side_story_prompts,
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
        ]

        # 並列でリクエスト実行
        results = self.llm_service_adapter.request_json_parallel(params=params)

        # 結果の整形
        knowhow_data = results[0]
        act_data = results[1]
        answer_attitude_data = results[2]
        side_story_data = results[3]
        # 抽出されたノウハウの文字列化
        knowhow_str = make_extracted_knowhow_str(
            recommended_action=knowhow_data.get("recommended_action", "情報なし"),
            tips=knowhow_data.get("tips", "情報なし"),
            condition=knowhow_data.get("condition", "情報なし"),
            reason=knowhow_data.get("reason", "情報なし"),
            action_specificity_level=knowhow_data.get(
                "action_specificity_level", "情報なし"
            ),
            transition_reason=knowhow_data.get("transition_reason", "情報なし"),
        )
        # 知識抽出データに文字列を追加
        knowhow_data["knowhow_str"] = knowhow_str

        return knowhow_data, act_data, answer_attitude_data, side_story_data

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

    def _should_move_to_next_question(
        self, session_data: SessionData, is_satisfied: bool, is_unanswerable: bool
    ) -> Tuple[bool, str]:
        """
        次の質問に移動すべきかを判定する
        """
        # ターン数のカウント
        n_same_question = self._get_n_same_question(session_data)
        logger.info(f"同じ質問の回数: {n_same_question}")
        turn_limit_reached = n_same_question >= MAX_TURN_PER_QUESTION

        # 判定結果
        should_move = turn_limit_reached or is_unanswerable or is_satisfied

        # 理由の設定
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

    def _move_to_next_question(
        self, session_data: SessionData, dialogue_plan: DialoguePlan, current_page: str
    ) -> None:
        """
        次の質問に移動する処理
        """
        session_data.cur_q_idx += 1

        # 全ての質問が終了したら次のステージへ
        q_list = dialogue_plan.get_questions_by_page(
            session_idx=session_data.cur_session_idx, page_name=current_page
        )

        if session_data.cur_q_idx == len(q_list):
            logger.info("全てのquestionを聞き終わったため、次のステージに移行します")
            session_data.cur_state = DialogueState.SUPPLEMENTARY_CONFIRMATION.value
        else:
            session_data.cur_state = DialogueState.QUESTION.value

    def _move_to_side_story(
        self, session_data: SessionData, topic: str, dialogue_plan: DialoguePlan, current_page: str
    ) -> None:
        """
        脱線した話題に移動する処理
        """

        if session_data.cur_side_story_idx is None:
            session_data.cur_side_story_idx = 1
        else:
            session_data.cur_side_story_idx += 1

        side_story = SideStory(
            session_idx=session_data.cur_session_idx,
            q_idx=session_data.cur_q_idx,
            doc_idx=session_data.cur_doc_idx,
            side_story_idx=session_data.cur_side_story_idx,
            topic=topic,
            knowhow_list=[],
            remaining_turns=10,
        )

        session_data.cur_state = DialogueState.SIDE_STORY.value
        session_data.side_story_list.append(side_story)



