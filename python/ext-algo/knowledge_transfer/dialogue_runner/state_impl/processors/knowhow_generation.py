from typing import Any, Dict, List

from ....core.chat_ui import UIResult
from ....core.session_data import QAKnowhow, SessionData, TopicQAKnowhow
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.background_task import register_as_background_task
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.knowhow_generation import (
    make_knowhow_confirmation_prompts,
    make_knowhow_generation_prompts,
    make_knowhow_modification_prompts,
    make_reshow_knowhow_prompts,
    make_show_knowhow_prompts,
)
from ..prompts.shared_setting import make_interviewer_prompt, make_reviewer_prompt

logger = get_logger(__name__)

MAX_TURN_KNOWHOW_MODIFICATION = 2


def _is_ready_to_generate_knowhow(session_data: SessionData) -> bool:
    """ノウハウを生成する条件を確認する"""
    return (
        session_data.cur_state == DialogueState.SUPPLEMENTARY_CONFIRMATION.value
        and not session_data.is_knowhow_generated()
        and session_data.cur_doc_idx is not None
        and session_data.cur_q_idx is not None
    )


class KnowhowGenerationProcessor(BaseStateProcessor):
    def process_input(self, session_data: SessionData) -> Dict[str, Any] | None:
        """
        ノウハウの修正が必要かどうかを判定する
        """
        logger.info("ノウハウ生成の入力処理を開始します")

        # 修正回数の上限に達している場合は次のステージへ
        if self._is_max_turns_reached(session_data):
            logger.info(
                f"ノウハウ修正リクエストの回数が{MAX_TURN_KNOWHOW_MODIFICATION}回を超えたため、次のステージに移動します"
            )
            self._transition_to_next_state(session_data)
            return {}

        # そうでない場合は、ノウハウに対するフィードバックを見て修正が必要かどうか判定
        filtered_messages = session_data.get_current_messages()
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)
        knowhow_confirmation_prompts = make_knowhow_confirmation_prompts(
            messages=filtered_messages,
            n_histories=2,
        )

        param = LLMRequestParam(
            system=system_reviewer_prompt,
            messages=knowhow_confirmation_prompts,
            model=self.get_model_name(LLMModel.GPT_4O),
        )
        verification_data = self.llm_service_adapter.request_json(param)
        is_satisfied = verification_data.get("is_satisfied", True)
        reasoning = verification_data.get("reasoning", "")
        logger.info(f"ノウハウの修正が不要か: {is_satisfied}, 根拠: {reasoning}")

        # ノウハウの内容が十分な場合は次のステージへ
        if is_satisfied:
            logger.info("ノウハウの内容が十分なため、次のステージに移動します")
            self._transition_to_next_state(session_data)
            return {}

        return {}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        ノウハウの生成、または修正を行い、応答を生成する
        """
        # 深掘り質問かどうかを判定
        is_deep_dive = self._is_deep_dive(session_data)
        if is_deep_dive:
            # 修正段階（2回目以降）
            logger.info("ノウハウの修正を行います（深掘り対話）")
            return self._show_modified_knowhow(session_data)
        else:
            # 初回表示
            logger.info("初回のノウハウ提示を行います")
            return self._show_initial_knowhow(session_data)

    def _is_deep_dive(self, session_data: SessionData) -> bool:
        """
        現在のノウハウ生成が深掘り（修正）段階かどうかを判定する
        同じステージでの対話履歴を確認
        """
        n_same_state = self._get_n_same_state(session_data)
        # ノウハウが一度生成されていて、かつ同じステージでの対話が1回以上ある場合は深掘りと判定
        return session_data.is_knowhow_generated() and n_same_state >= 1

    def _get_n_same_state(self, session_data: SessionData) -> int:
        """
        同じステージでの対話回数を取得する
        """
        n_same_state = len(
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
        logger.info(f"同じステージでの対話回数: {n_same_state}")
        return n_same_state

    def _is_max_turns_reached(self, session_data: SessionData) -> bool:
        """同じ状態での対話回数をカウント"""
        n_same_state = self._get_n_same_state(session_data)
        return n_same_state >= MAX_TURN_KNOWHOW_MODIFICATION

    def _transition_to_next_state(self, session_data: SessionData) -> None:
        """
        次のステージに進む処理
        """
        if session_data.cur_doc_idx + 1 >= len(
            session_data.get_dialogue_plan().get_page_list(
                session_idx=session_data.cur_session_idx
            )
        ):
            logger.info("最後のページまで到達したので、熟練者の経験談を聞きます")
            session_data.cur_doc_idx = None
            session_data.cur_q_idx = None
            session_data.cur_state = DialogueState.EXPERT_STORY_START.value
        else:
            logger.info("次のページに移動します")
            session_data.cur_doc_idx += 1
            session_data.cur_q_idx = 0
            session_data.cur_state = DialogueState.QUESTION.value

    @register_as_background_task(
        name="generate_knowhow",
        condition=_is_ready_to_generate_knowhow,
        description="質問回答に基づいてノウハウを生成する",
    )
    def _generate_initial_knowhow(self, session_data: SessionData) -> None:
        """初回のノウハウ生成を行う"""
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)

        # 質問リストを取得
        question_contents = self._get_question_contents_for_current_page(session_data)
        filtered_messages = session_data.get_current_messages_with_state_values(
            state_values=[
                DialogueState.QUESTION.value,
                DialogueState.SUPPLEMENTARY_CONFIRMATION.value,
            ]
        )
        # ノウハウ生成と表示用の応答を並列で生成
        params = [
            # QAベースのノウハウ生成
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=make_knowhow_generation_prompts(
                    messages=filtered_messages,
                    question_contents=question_contents,
                    n_histories=20,
                    knowhow_format="qa",
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            # トピックベースのノウハウ生成
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=make_knowhow_generation_prompts(
                    messages=filtered_messages,
                    question_contents=question_contents,
                    n_histories=20,
                    knowhow_format="topic",
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
        ]
        results = self.llm_service_adapter.request_json_parallel(params=params)

        # 各ページごとに1つQAノウハウリストが生成されるため、append
        qa_based_knowhow = session_data.dict_to_qa_based_knowhow(
            results[0].get("知識", []).get("QAペア", [])
        )
        session_data.qa_based_knowhow_list.append(qa_based_knowhow)

        # 各ページごとに複数トピックベースノウハウリストが生成されるため、extend
        list_topic_based_knowhow = session_data.dict_to_topic_based_knowhow(
            results[1].get("知識", [])
        )
        session_data.topic_based_knowhow_list.extend(list_topic_based_knowhow)

    def _show_initial_knowhow(self, session_data: SessionData) -> UIResult:
        """初回のノウハウ提示処理"""
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )

        # QAベースとトピックベースのノウハウがまだ生成されていない場合は生成
        if not session_data.is_knowhow_generated():
            logger.info(
                "ノウハウ生成がバックグラウンドで完了していないため、生成します"
            )
            self._generate_initial_knowhow(session_data)

        else:
            # 補足ステージでの対話があれば、ノウハウを修正
            self._check_supplementary_dialogue_and_modify_knowhow(session_data)

        # 表示用応答生成
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=make_show_knowhow_prompts(
                messages=session_data.messages,
                n_histories=4,
                is_modification_required=True,
            ),
            model=self.get_model_name(LLMModel.GPT_4O),
        )
        result = self.llm_service_adapter.request_json(param)
        response = result.get("content", "")

        # 表示用のノウハウ文字列を生成
        current_qa_based_knowhow = session_data.get_qa_based_knowhow(
            doc_idx=session_data.cur_doc_idx,
            session_idx=session_data.cur_session_idx,
        )
        display_text = current_qa_based_knowhow.to_str()

        return UIResult(response=response, display_text=display_text)

    def _show_modified_knowhow(self, session_data: SessionData) -> UIResult:
        """ノウハウの修正を行い、修正後のノウハウを提示する"""
        logger.info("ノウハウの修正を開始します")
        filtered_messages = session_data.get_current_messages()
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )

        # 修正用のプロンプトを生成
        modification_request = filtered_messages[-1]
        logger.info(f"熟練社員による修正指示: {modification_request}")

        params = [
            # QAベースノウハウの修正
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=make_knowhow_modification_prompts(
                    messages=[modification_request],
                    knowhow_str=session_data.qa_based_knowhow_to_jsonstr(
                        doc_idx=session_data.cur_doc_idx,
                        session_idx=session_data.cur_session_idx,
                    ),
                    n_histories=2,
                    knowhow_format="qa",
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            # トピックベースノウハウの修正
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=make_knowhow_modification_prompts(
                    messages=[modification_request],
                    knowhow_str=session_data.topic_based_knowhow_to_jsonstr(
                        doc_idx=session_data.cur_doc_idx,
                        session_idx=session_data.cur_session_idx,
                    ),
                    n_histories=2,
                    knowhow_format="topic",
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            # 応答の生成
            LLMRequestParam(
                system=system_interviewer_prompt,
                messages=make_reshow_knowhow_prompts(
                    messages=session_data.messages,
                    n_histories=4,
                    # max修正回数に達している場合は、切り上げる
                    is_modification_required=not self._is_max_turns_reached(
                        session_data
                    ),
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
        ]
        results = self.llm_service_adapter.request_json_parallel(params=params)

        # 修正されたQAベースノウハウの保存
        modified_qa_result = results[0]
        if modified_qa_result is not None:
            modified_qa_knowhow = session_data.dict_to_qa_based_knowhow(
                modified_qa_result.get("知識", {}).get("QAペア", [])
            )
            session_data.update_qa_based_knowhow(
                data=modified_qa_knowhow,
                doc_idx=session_data.cur_doc_idx,
                session_idx=session_data.cur_session_idx,
            )

            # 補足があれば追加
            if "補足" in modified_qa_result.get("知識", {}):
                self._add_supplementary(
                    session_data=session_data,
                    supplementary=modified_qa_result.get("知識", {}).get("補足", []),
                )

        # 修正されたトピックベースノウハウの保存
        modified_topic_result = results[1]
        if modified_topic_result is not None:
            modified_topic_knowhow = results[1].get("知識", {})
            # 辞書を TopicQAKnowhow オブジェクトのリストに変換してから更新
            topic_based_knowhow = session_data.dict_to_topic_based_knowhow(
                modified_topic_knowhow
            )
            session_data.update_topic_based_knowhow(
                data=topic_based_knowhow,
                doc_idx=session_data.cur_doc_idx,
                session_idx=session_data.cur_session_idx,
            )

        # ここでは、「具体的な修正ポイントの中身」には触れないように指示している
        # （並列リクエストをする関係上、差分の情報にはアクセスできないため）
        if results[2] is not None:
            response = results[2].get("content", "")
        else:
            response = ""

        # 表示用のノウハウ文字列を生成
        qa_based_knowhow = session_data.get_qa_based_knowhow(
            doc_idx=session_data.cur_doc_idx,
            session_idx=session_data.cur_session_idx,
        )
        display_text = qa_based_knowhow.to_str()
        return UIResult(response=response, display_text=display_text)

    def _check_supplementary_dialogue_and_modify_knowhow(
        self, session_data: SessionData
    ) -> None:
        """補足ステージでの対話があった場合にノウハウを更新する"""
        # 補足ステージにおける対話を取得
        filtered_messages = session_data.get_current_messages_with_state_values(
            state_values=[DialogueState.SUPPLEMENTARY_CONFIRMATION.value]
        )

        # 補足があったことを判定（3件以上の発言があれば補足があったとみなす）
        if len(filtered_messages) > 2:
            logger.info(
                "補足ステージでの補足説明があったため、対話からの抽出ノウハウを更新します"
            )
            system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)
            question_contents = self._get_question_contents_for_current_page(
                session_data
            )

            # QAベースノウハウは補足部分の修正を行う
            params = [
                LLMRequestParam(
                    system=system_reviewer_prompt,
                    messages=make_knowhow_generation_prompts(
                        messages=filtered_messages,
                        question_contents=question_contents,
                        n_histories=20,
                        knowhow_format="supplemental",
                    ),
                    model=self.get_model_name(LLMModel.GPT_4O_MINI),
                ),
                LLMRequestParam(
                    system=system_reviewer_prompt,
                    messages=make_knowhow_generation_prompts(
                        messages=filtered_messages,
                        question_contents=question_contents,
                        n_histories=20,
                        knowhow_format="topic",
                    ),
                    model=self.get_model_name(LLMModel.GPT_4O_MINI),
                ),
            ]

            results = self.llm_service_adapter.request_json_parallel(params=params)

            # QAベースノウハウの補足を追加
            self._add_supplementary(
                session_data=session_data,
                supplementary=results[0].get("知識", {}).get("補足", []),
            )

            # トピックベースノウハウは、past_knowhow_listに追加
            topic_based_knowhow = session_data.dict_to_topic_based_knowhow(
                results[1].get("知識", [])
            )
            session_data.topic_based_knowhow_list.extend(topic_based_knowhow)

    def _add_supplementary(
        self, session_data: SessionData, supplementary: List[Dict]
    ) -> None:
        """補足情報をノウハウに追加する"""
        if supplementary:
            session_data.add_supplementary(
                supplementary=supplementary,
                doc_idx=session_data.cur_doc_idx,
                session_idx=session_data.cur_session_idx,
            )
            logger.info(f"補足情報が追加されました: {len(supplementary)}件")

    def _get_question_contents_for_current_page(
        self, session_data: SessionData
    ) -> List[str]:
        """現在のページの質問リストを取得する"""
        dialogue_plan = session_data.get_dialogue_plan()
        current_page = dialogue_plan.get_page_name_from_doc_idx(
            session_idx=session_data.cur_session_idx,
            doc_idx=session_data.cur_doc_idx,
        )
        q_list = dialogue_plan.get_questions_by_page(
            session_idx=session_data.cur_session_idx, page_name=current_page
        )

        # 質問の内容だけをリストとして抽出
        question_contents = [q.content for q in q_list]
        logger.info(f"現在のページの質問数: {len(question_contents)}")
        return question_contents
