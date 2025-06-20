import json
import os
import time
import traceback

from dotenv import load_dotenv

from knowledge_transfer.dialogue_planner.planners.sequential import LLMSequentialPlanner
from knowledge_transfer.services.llm_v2 import LLMModel, LLMServiceAdapter
from knowledge_transfer.services.session import SessionDataService, UserInfo

from ..core.chat_ui import UIResult
from ..core.config import SESSION_DATA_KEY
from ..core.dialogue_plan import DialoguePlan
from ..core.document import DocumentReaderResult
from ..core.session_data import PlanningStatus, SessionData
from ..utils.logger import get_logger
from .agent.dialogue_agent_impl import DialogueAgent
from .state.state_types import DialogueState

load_dotenv()
logger = get_logger(__name__)


class DialogueRunner:
    """
    対話システムの中核となるクラス。
    - DialogueAgentとの役割分担:
      - DialogueAgent: LLMを使った対話生成の実装を担当
      - DialogueRunner: セッション管理、UIとの連携、対話の前処理/後処理を担当

    UIからの入力を受け取り、SessionDataの管理を行いながら
    DialogueAgentに対話処理を委譲し、結果をUIに適した形で返却する。
    """

    def __init__(
        self,
        dialogue_agent: DialogueAgent | None = None,
        llm_service_adapter: LLMServiceAdapter | None = None,
        model_mapping: dict[LLMModel, str] | None = None,
    ):
        """
        DialogueRunnerのコンストラクタ

        Args:
            dialogue_agent: 対話エージェント。指定がない場合はデフォルトのDialogueAgentを使用
            llm_service_adapter: LLMサービスアダプタ。指定がない場合はデフォルトのAzureOpenAI設定を使用
            model_mapping: LLMモデルのマッピング。指定がない場合は環境変数から設定
        """
        self.llm_service_adapter = (
            llm_service_adapter or self._set_default_llm_adapter()
        )
        self.model_mapping = model_mapping or self._set_default_model_mapping()
        logger.info("モデルマッピングを次の通り設定しました: %s", self.model_mapping)

        self.dialogue_agent = dialogue_agent or self._set_default_dialogue_agent()

    def _set_default_llm_adapter(self) -> LLMServiceAdapter:
        """デフォルトのLLMサービスアダプタを設定"""
        from openai import AzureOpenAI

        client = AzureOpenAI(
            api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
            azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
            api_key=os.getenv("AZURE_OPENAI_API_KEY"),
            timeout=30.0,
            max_retries=3,
        )
        return LLMServiceAdapter(client)

    def _set_default_model_mapping(self) -> dict[LLMModel, str]:
        """デフォルトのモデルマッピングを設定"""
        return {
            LLMModel.GPT_4O: os.getenv("AZURE_OPENAI_MODEL_GPT4O"),
            LLMModel.GPT_4O_MINI: os.getenv("AZURE_OPENAI_MODEL_GPT4O_MINI"),
            LLMModel.GPT_4_1: os.getenv("AZURE_OPENAI_MODEL_GPT41"),
        }

    def _set_default_dialogue_agent(self) -> DialogueAgent:
        """デフォルトの対話エージェントを設定"""
        return DialogueAgent(
            llm_service_adapter=self.llm_service_adapter,
            model_mapping=self.model_mapping,
        )

    def _set_user_info(self, session_data: SessionData, user_info: UserInfo | None):
        """
        ユーザー情報をセッションデータにセットする
        """
        if user_info is None:
            return
        session_data.name = user_info.get("name", None)
        session_data.department = user_info.get("department", None)

    def _load_session_data(
        self, session_data_service: SessionDataService
    ) -> SessionData:
        """セッションデータを読み込む"""
        session_data = session_data_service.get(key=SESSION_DATA_KEY)
        user_info = session_data_service.get_user_info()
        session_data_dict = json.loads(session_data) if session_data is not None else {}
        session_data = SessionData(**session_data_dict)
        self._set_user_info(session_data, user_info)
        return session_data

    def _save_session_data(
        self, session_data: SessionData, session_data_service: SessionDataService
    ):
        """セッションデータを保存する"""
        session_data_dict = session_data.model_dump()
        session_data_service.save(
            key=SESSION_DATA_KEY,
            value=json.dumps(session_data_dict, ensure_ascii=False, indent=2),
        )

    # FIXME: これだけだと完全に上書きをさけられるわけじゃない。非同期処理のファイルを別に持つ必要がある。もしくは、メモリ上で非同期フィールドは更新しない。
    #  https://github.com/PKSHATechnology/ags-only-toyota-knowledge-transfer-algo/issues/275
    def _save_session_data_by_fields(
        self,
        session_data: SessionData,
        session_data_service: SessionDataService,
        fields: list[str],
    ):
        """セッションデータの一部のフィールドだけ同期して保存する"""
        # 最新のセッションデータを再取得
        latest_session_data = self._load_session_data(session_data_service)

        # 最新のセッションデータのうちfieldsだけを更新
        for field in fields:
            setattr(latest_session_data, field, getattr(session_data, field))

        self._save_session_data(latest_session_data, session_data_service)

    # FIXME: セッションのライフサイクル管理を全体的に見直す
    # これではユーザーが新画面を開いたかどうかに依存して、current session idxが代わり望ましくない
    # is_completed: trueにした瞬間にsession idxをインクリメントする仕組みが望ましい
    def reset_or_advance_session(self, session_data: SessionData) -> None:
        session_data.cur_doc_idx = 0
        session_data.cur_q_idx = 0
        session_data.last_message_time = time.time()
        session_data.cur_side_story_idx = 0

        # 前回の対話セッションが完了している場合は、次のセッションに進む
        if session_data.is_completed:
            self._advance_to_next_session(session_data)
        # そうでない場合は、未完了のセッションで得られたノウハウ・対話履歴を全て削除する
        else:
            self._reset_current_session(session_data)

        # セッションに基づいて適切なステージを設定
        self._set_initial_state(session_data)
        session_data.is_completed = False

    def _advance_to_next_session(self, session_data: SessionData) -> None:
        """完了済みのセッションから次のセッションに進める"""
        session_data.cur_session_idx += 1
        session_data.remove_remaining_turns_by_session_idx(
            session_idx=session_data.cur_session_idx
        )

    def _reset_current_session(self, session_data: SessionData) -> None:
        """未完了のセッションのデータをリセットする"""
        # TODO: この削除処理、記述が冗長なので何とかしたい
        # フィールド増やすたびにそのフィールドの削除処理が必要、ライフサイクル管理を抽象化したい
        session_data.remove_qa_based_knowhow_by_session_idx(
            session_idx=session_data.cur_session_idx
        )
        session_data.remove_topic_based_knowhow_by_session_idx(
            session_idx=session_data.cur_session_idx
        )
        session_data.remove_messages_by_session_idx(
            session_idx=session_data.cur_session_idx
        )
        session_data.remove_persona_info_by_session_idx(
            session_idx=session_data.cur_session_idx
        )
        session_data.remove_expert_story_plan_by_session_idx(
            session_idx=session_data.cur_session_idx
        )
        session_data.remove_remaining_turns_by_session_idx(
            session_idx=session_data.cur_session_idx
        )
        session_data.remove_side_story_list_by_session_idx(
            session_idx=session_data.cur_session_idx
        )

    # FIXME: 中身の実装知らないといけない状態になっておりなかなかまずい
    def _set_initial_state(self, session_data: SessionData) -> None:
        """セッションに応じた初期ステージを設定する"""
        dialogue_plan = session_data.get_dialogue_plan()
        if session_data.cur_session_idx > 0:
            if dialogue_plan.is_valid_session(session_data.cur_session_idx):
                session_data.cur_state = DialogueState.GOAL_AGREEMENT.value
            else:
                logger.info(
                    f"セッションID({session_data.cur_session_idx})が有効ではないため、セッションを終了します"
                )
                session_data.cur_state = DialogueState.SESSION_END.value
        else:
            session_data.cur_state = DialogueState.GOAL_AGREEMENT.value

    def init_session(
        self,
        session_data_service: SessionDataService,
        document_reader_result: DocumentReaderResult,
        dialogue_plan: DialoguePlan,
    ):
        """
        セッションIDを新規作成した際に1回だけ呼び出す
        セッションデータにドキュメントと対話計画を格納する
        """
        session_data = self._load_session_data(session_data_service)
        session_data.init_session(
            document_reader_result=document_reader_result,
            dialogue_plan=dialogue_plan,
        )
        self._save_session_data(session_data, session_data_service)

    def is_chat_ready(self, session_data_service: SessionDataService) -> bool:
        """
        チャットが準備できているかどうかを返す
        """
        session_data = self._load_session_data(session_data_service)
        return session_data.is_chat_ready()

    def get_page_numbers_to_display(
        self, session_data_service: SessionDataService
    ) -> list[int]:
        """
        セッションデータからページ番号を取得してUIに表示する
        """
        session_data = self._load_session_data(session_data_service)
        return session_data.get_page_numbers_to_display()

    def chat_completion(
        self,
        user_message: str,
        session_data_service: SessionDataService,
        is_reloaded: bool = False,
    ) -> UIResult:
        """
        ユーザーの質問に対して回答を生成する
        """
        # TODO: ここで堅牢性を上げるアプローチ考える
        # TODO: 失敗した場合にステートを遷移しない方法定義する
        session_data = self._load_session_data(session_data_service)

        # リロードが行われた場合は、セッションをリセットするか、次のセッションに進める
        if is_reloaded:
            # align
            session_data._align_question_ids()
            self.reset_or_advance_session(session_data)

        # FIXME: reload時の挙動を再考する
        user_message = user_message.strip()
        session_data.append_user_message(content=user_message)

        # TODO: 失敗している場合のretry？
        ui_result = self.dialogue_agent.run(session_data)
        session_data.append_assistant_message(
            content=ui_result.response,
            display_text=ui_result.display_text,
            metadata=ui_result.metadata,
        )
        self._save_session_data(session_data, session_data_service)
        return ui_result

    def run_background_tasks(self, session_data_service: SessionDataService) -> None:
        """
        バックグラウンドタスクを実行する

        FIXME: session dataをloadした後にsession dataが書き変わった場合、上書きされてしまう
        上書きを防ぐ構造を整理する必要がある
        """
        session_data = self._load_session_data(session_data_service)
        self.dialogue_agent.run_background_tasks(session_data)

        self._save_session_data_by_fields(
            session_data,
            session_data_service,
            fields=[
                "qa_based_knowhow_list",
                "topic_based_knowhow_list",
                "updated_hypothesis_list",
                "expert_story_plan",
            ],
        )

        # 次回対話セッションの立案
        if self._should_update_next_dialogue_plan(session_data):
            logger.info("次回対話セッションの立案を開始します")
            self._update_next_dialogue_plan(session_data, session_data_service)
            logger.info("次回対話セッションの立案を完了しました")

    def _should_update_next_dialogue_plan(self, session_data: SessionData) -> bool:
        """
        次回対話セッションの立案を更新するかどうかを判定する
        """
        # FIXME: stateの中身を知らないといけない実装になっているので修正
        # return session_data.cur_state == DialogueState.WRAPUP.value
        return session_data.is_completed

    def _update_next_dialogue_plan(
        self, session_data: SessionData, session_data_service: SessionDataService
    ) -> None:
        """
        次回対話セッションの立案を更新する
        """
        # 対話プランの更新ステータスをin progressにする
        session_data.set_planning_status(PlanningStatus.IN_PROGRESS)

        # この瞬間にs3に書き込まれ、ステータスがin progressとなり、対話画面はload中となる
        self._save_session_data_by_fields(
            session_data,
            session_data_service,
            fields=[
                "planning_status",
                "planning_status_updated_at",
            ],
        )

        # 対話プランの更新を行う
        try:
            planner = LLMSequentialPlanner(
                llm_service=self.llm_service_adapter,
                model_name=self.model_mapping[
                    LLMModel.GPT_4O
                ],  # FIXME: ここにはSonnet 3.7を使いたい
            )
            next_plan = planner.create_plan(session_data=session_data, start_page=None)
            session_data.dialogue_plan = next_plan
        except Exception as e:
            logger.error(
                f"対話プランの更新に失敗しました: {e}。Fallback対話プランとしてデフォルト設定のまま次回の対話を開始します"
            )
            logger.error(traceback.format_exc())
        finally:
            session_data.set_planning_status(PlanningStatus.READY)
            self._save_session_data_by_fields(
                session_data,
                session_data_service,
                fields=[
                    "planning_status",
                    "planning_status_updated_at",
                    "dialogue_plan",
                ],
            )

    def get_result_as_csv_string(self, session_data_service: SessionDataService) -> str:
        """
        対話の結果をCSV形式の文字列に変換する
        """
        session_data = self._load_session_data(session_data_service)
        return session_data.get_knowhow_report_as_csv_string()
