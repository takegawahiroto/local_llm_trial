from typing import Any, Dict, List, Optional, Tuple

from ....core.chat_ui import UIResult
from ....core.session_data import ExpertStoryPlan, SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.background_task import register_as_background_task
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.expert_story import (
    make_expert_story_end_checking_prompts,
    make_expert_story_execute_prompts,
    make_expert_story_knowhow_gen_prompts,
    make_expert_story_plan_prompts,
    make_expert_story_reflection_prompts,
)
from ..prompts.shared_setting import make_interviewer_prompt, make_reviewer_prompt

logger = get_logger(__name__)

N_TURNS_EXPERT_STORY = 5


def _is_ready_to_generate_expert_story_plan(session_data: SessionData) -> bool:
    """エキスパートストーリープランを生成する条件を確認する"""
    return (
        session_data.cur_state == DialogueState.SUPPLEMENTARY_CONFIRMATION.value
        and session_data.get_expert_story_plan() is None
        # 最後のページの場合
        and session_data.cur_doc_idx
        == len(
            session_data.get_dialogue_plan().get_page_list(
                session_idx=session_data.cur_session_idx
            )
        )
        - 1
    )


class ExpertStoryProcessor(BaseStateProcessor):
    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        """
        エキスパートストーリーの入力処理：
        - 対話分析と戦略生成
        - 対話終了条件のチェック
        - 次のステージへの移行条件の判定
        - 強制終了/最終ターン時のノウハウ生成と保存、ステート遷移
        """
        logger.info("エキスパートストーリーの入力処理を開始します")
        metadata = {}

        # 対話メッセージの取得
        filtered_messages = self._get_filtered_messages(session_data)
        metadata = self._analyze_dialogue_and_check_end_condition(
            session_data, filtered_messages, metadata
        )

        # 強制終了または残り1ターンの場合はノウハウ生成・保存・遷移
        if self._is_last_expert_story_message(session_data):
            logger.info(
                "Expert-Story強制終了または最終ターン。ノウハウ生成・保存・WRAPUP遷移を実行します。"
            )
            knowhow_param = self._create_knowhow_prompt_param(
                session_data, filtered_messages
            )
            knowhow_result = self.llm_service_adapter.request_json(knowhow_param)
            knowhow = knowhow_result.get("知識", [])
            if knowhow:
                self._save_knowhow(session_data, knowhow)
            self._transition_to_next_state(session_data)
            return {}

        return metadata

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        エキスパートストーリーの応答生成：
        - 残りターン数の初期化/更新
        - エキスパートストーリープランの確認・生成
        - エキスパートストーリーの発話生成
        """
        logger.info("エキスパートストーリーの応答生成を開始します")

        # レスポンスメタデータの初期化
        response_metadata = {}

        # 残りターン数の初期化または更新
        if session_data.remaining_turns is None:
            # 初回ターンの場合は初期化
            session_data.remaining_turns = N_TURNS_EXPERT_STORY
            logger.info(f"残りターン数を初期化しました: {session_data.remaining_turns}")
        elif session_data.remaining_turns > 0:
            # 初回以外はターン数減少
            session_data.remaining_turns -= 1
            logger.info(f"残りターン数を更新しました: {session_data.remaining_turns}")
        else:
            logger.warning(f"残りターン数が不正です: {session_data.remaining_turns}")

        # エキスパートストーリープランの確認・生成
        expert_story_plan = self._ensure_expert_story_plan(session_data)

        # remaining_turnsは常にUIに必要なので追加
        response_metadata["remaining_turns"] = session_data.remaining_turns

        # process_inputから渡されたmetadataの取り込み
        if metadata:
            response_metadata.update(self._prepare_response_metadata(metadata))

        # CHANGED: ゴール合意の直後に遷移してくるパターンを考慮し、事前の会話知識がある状態でスタート
        filtered_messages = [
            message
            for message in session_data.messages
            if message.session_idx == session_data.cur_session_idx
        ]

        # 戦略が渡されていない場合（ステート遷移直後など）は初期戦略を生成
        strategy = metadata.get("strategy", "")
        if not strategy:
            strategy = self._generate_initial_strategy(
                session_data, filtered_messages, expert_story_plan
            )
            response_metadata["strategy"] = strategy

        # 応答生成
        response = self._generate_response_only(
            session_data, filtered_messages, expert_story_plan, strategy
        )

        return UIResult(
            response=response,
            display_text=None,
            metadata=response_metadata,
        )

    def _generate_response_only(
        self,
        session_data: SessionData,
        filtered_messages: List,
        expert_story_plan: Any,
        strategy: str,
    ) -> str:
        """エキスパートストーリーの発話のみを生成する（ノウハウ生成はprocess_inputで行う）"""
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        execute_param = self._create_execute_prompt_param(
            session_data,
            filtered_messages,
            system_interviewer_prompt,
            expert_story_plan,
            strategy,
        )
        result = self.llm_service_adapter.request_json(execute_param)
        return result.get("content", "")

    def _is_last_expert_story_message(self, session_data: SessionData) -> bool:
        """最後のメッセージであるかどうかを判定する"""
        return session_data.remaining_turns <= 1

    def _ensure_expert_story_plan(self, session_data: SessionData) -> ExpertStoryPlan:
        """エキスパートストーリープランが存在しない場合は生成する"""
        expert_story_plan = session_data.get_expert_story_plan()
        if expert_story_plan is None:
            logger.info("エキスパートストーリープランがないので、生成します")
            self._generate_expert_story_plan(session_data)
            expert_story_plan = session_data.get_expert_story_plan()
            logger.info(f"エピソードステージの対話戦略: {expert_story_plan.to_str()}")

        return expert_story_plan

    def _generate_initial_strategy(
        self, session_data: SessionData, filtered_messages: List, expert_story_plan: Any
    ) -> str:
        """初期戦略を生成する（ステート遷移直後など）"""
        return "(初回対話のためリフレクション結果はまだありません)"

    def _get_filtered_messages(self, session_data: SessionData) -> List:
        """現在のセッションのエキスパートストーリーステージのメッセージを取得する"""
        return [
            message
            for message in session_data.messages
            if message.state == DialogueState.EXPERT_STORY.value
            and message.session_idx == session_data.cur_session_idx
        ]

    def _analyze_dialogue_and_check_end_condition(
        self,
        session_data: SessionData,
        filtered_messages: List,
        metadata: Dict[str, Any],
    ) -> Dict[str, Any]:
        """対話分析と戦略生成、および終了条件のチェックを行う"""
        # エキスパートストーリープランの取得
        expert_story_plan = session_data.get_expert_story_plan()
        if expert_story_plan is None:
            # process_input段階ではプランがない可能性がある（generate_responseで生成される）
            logger.info("エキスパートストーリープランがまだ生成されていません")
            return metadata

        # レビュアープロンプトの生成
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)

        # 並列リクエストのパラメータを準備
        params = self._prepare_analysis_params(
            session_data, filtered_messages, system_reviewer_prompt, expert_story_plan
        )

        # 並列リクエスト実行
        results = self.llm_service_adapter.request_json_parallel(params=params)

        # 結果の処理
        metadata = self._process_reflection_result(results[0], metadata)
        metadata = self._process_end_checking_result(session_data, results[1], metadata)

        return metadata

    def _prepare_analysis_params(
        self,
        session_data: SessionData,
        filtered_messages: List,
        system_reviewer_prompt: str,
        expert_story_plan: Any,
    ) -> List[LLMRequestParam]:
        """対話分析と終了条件チェックのためのリクエストパラメータを準備する"""
        return [
            # 対話の分析と戦略生成
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=make_expert_story_reflection_prompts(
                    messages=filtered_messages,
                    name=session_data.name,
                    remaining_turns=session_data.remaining_turns,
                    dialogue_plan=expert_story_plan.to_str(),
                    n_histories=20,
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
            # 対話終了条件のチェック
            LLMRequestParam(
                system=system_reviewer_prompt,
                messages=make_expert_story_end_checking_prompts(
                    messages=filtered_messages,
                    n_histories=5,
                ),
                model=self.get_model_name(LLMModel.GPT_4O),
            ),
        ]

    def _process_reflection_result(
        self, reflection_data: Dict, metadata: Dict[str, Any]
    ) -> Dict[str, Any]:
        """対話分析結果を処理する"""
        expert_state = reflection_data.get("expert_state", "")
        progress = reflection_data.get("progress", "")
        time_check = reflection_data.get("time_check", "")
        strategy = reflection_data.get("strategy", "")

        reviewer_suggestion = f"""
熟練者の状態: {expert_state}
進捗状況: {progress}
時間管理: {time_check}
次の対話戦略: {strategy}
""".strip()
        logger.info(f"reviewer_suggestion: {reviewer_suggestion}")

        metadata["reviewer_suggestion"] = reviewer_suggestion
        metadata["strategy"] = strategy
        return metadata

    def _process_end_checking_result(
        self,
        session_data: SessionData,
        end_checking_data: Dict,
        metadata: Dict[str, Any],
    ) -> Dict[str, Any]:
        """対話終了条件のチェック結果を処理する"""
        should_end_conversation = end_checking_data.get(
            "should_end_conversation", False
        )
        reason = end_checking_data.get("reason", "")

        logger.info(f"should_end_conversation: {should_end_conversation}")
        logger.info(f"reason: {reason}")

        metadata["should_end_conversation"] = should_end_conversation
        metadata["should_end_conversation_reason"] = reason

        # 対話終了条件が満たされた場合は残りターン数を1に設定
        if should_end_conversation:
            session_data.remaining_turns = 1

        return metadata

    def _transition_to_next_state(self, session_data: SessionData) -> None:
        """ステージ移行の処理を行う"""
        logger.info(
            "エキスパートストーリーの最後のメッセージなので、次のステージに移動します"
        )
        session_data.cur_state = DialogueState.WRAPUP.value
        # 次回以降のセッションのためにリセット
        session_data.remaining_turns = None

    def _prepare_response_metadata(self, metadata: Dict[str, Any]) -> Dict[str, Any]:
        """UIResultのメタデータを準備する"""
        return {
            "reviewer_suggestion": metadata.get("reviewer_suggestion"),
            "should_end_conversation": metadata.get("should_end_conversation"),
            "should_end_conversation_reason": metadata.get(
                "should_end_conversation_reason"
            ),
        }

    def _create_execute_prompt_param(
        self,
        session_data: SessionData,
        filtered_messages: List,
        system_interviewer_prompt: str,
        expert_story_plan: Any,
        strategy: str,
    ) -> LLMRequestParam:
        """エキスパートストーリー実行プロンプトのパラメータを作成する"""
        user_messages = make_expert_story_execute_prompts(
            messages=filtered_messages,
            name=session_data.name,
            remaining_turns=session_data.remaining_turns,
            dialogue_plan=expert_story_plan.to_str(
                include_conversation_plan=True,
                include_guidance_notes=False,
                include_dialogue_analysis=False,
            ),
            strategy=strategy,
            document_summary=session_data.get_current_session_knowhow_context_summary(
                include_pages=False
            ),
            dialogue_knowhow=session_data.get_current_session_knowhow_as_str(),
            n_histories=5,
        )
        logger.info(f"execute expert story user_messages: {user_messages}")

        return LLMRequestParam(
            system=system_interviewer_prompt,
            messages=user_messages,
            model=self.get_model_name(LLMModel.GPT_4O),
        )

    def _create_knowhow_prompt_param(
        self, session_data: SessionData, filtered_messages: List
    ) -> LLMRequestParam:
        """ノウハウ生成プロンプトのパラメータを作成する"""
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)
        return LLMRequestParam(
            system=system_reviewer_prompt,
            messages=make_expert_story_knowhow_gen_prompts(
                messages=filtered_messages,
                name=session_data.name,
                n_histories=30,
            ),
            model=self.get_model_name(LLMModel.GPT_4O),
        )

    def _save_knowhow(self, session_data: SessionData, knowhow_data: Dict) -> None:
        """ノウハウデータを処理して保存する"""
        if not knowhow_data:
            return

        topic_based_knowhow = session_data.dict_to_topic_based_knowhow(knowhow_data)
        session_data.topic_based_knowhow_list.extend(topic_based_knowhow)
        logger.info(f"expert_story_knowhow: {topic_based_knowhow}")

    @register_as_background_task(
        name="generate_expert_story_plan",
        condition=_is_ready_to_generate_expert_story_plan,
        description="次のセッションで使用するエキスパートストーリープランを事前に生成する",
    )
    def _generate_expert_story_plan(self, session_data: SessionData) -> None:
        """エキスパートストーリープランを生成する"""
        logger.info("expert_story_planを生成します")
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)

        # 全てのメッセージを取得
        filtered_messages = session_data.messages

        param = LLMRequestParam(
            system=system_reviewer_prompt,
            messages=make_expert_story_plan_prompts(
                messages=filtered_messages,
                name=session_data.name,
                n_histories=30,
                document_summary=session_data.get_current_session_knowhow_context_summary(
                    include_pages=False
                ),
                dialogue_knowhow=session_data.get_current_session_knowhow_as_str(),
                remaining_turns=session_data.remaining_turns,
            ),
            model=self.get_model_name(LLMModel.GPT_4O),
        )

        data = self.llm_service_adapter.request_json(param)
        session_data.set_expert_story_plan(plan=ExpertStoryPlan(**data))

    @staticmethod
    def is_first_expert_story_message(session_data: SessionData) -> bool:
        """このステージにおける最初の発話であるかどうかを判定する"""
        # このステージのassistantメッセージを取得
        expert_story_messages = [
            message
            for message in session_data.messages
            if message.state == DialogueState.EXPERT_STORY.value
            and message.role == "assistant"
            and message.session_idx == session_data.cur_session_idx
        ]

        # メッセージが0件の場合は最初の発話
        return len(expert_story_messages) == 0

    @staticmethod
    def is_last_expert_story_message(session_data: SessionData) -> bool:
        """このステージにおける最後の発話であるかどうかを判定する"""
        # remaining_turnsが1の場合は最後の発話
        return session_data.remaining_turns == 1
