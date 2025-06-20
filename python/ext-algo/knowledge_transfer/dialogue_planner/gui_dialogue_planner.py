"""
対話プランを考案する責務を担うクラス

手動起動タイプ：
GUI上でページ選択を起動した際に、対話計画を返す。入力として開始点となるページ、およびセッションデータを受け取る。
"""

import json
import traceback
from abc import ABC, abstractmethod
from typing import Optional

from ..core.config import SESSION_DATA_KEY
from ..core.dialogue_plan import DialoguePlan
from ..core.document import DocumentReaderResult
from ..core.session_data import PlanningStatus, SessionData
from ..services.llm_v2 import LLMServiceAdapter
from ..services.session import SessionDataService, UserInfo
from ..utils.logger import get_logger
from .planners.sequential import LLMSequentialPlanner

logger = get_logger(__name__)


class GUIDialoguePlannerInterface(ABC):
    @abstractmethod
    def init_session(
        self,
        session_data_service: SessionDataService,
        document_reader_result: DocumentReaderResult,
        dialogue_plan: DialoguePlan,
    ) -> None:
        """
        ユーザーがまだ一回も対話したことがない場合、
        セッションデータにドキュメント読み込み結果および初期対話プランを紐づける処理を行う
        """
        pass

    @abstractmethod
    def update_dialogue_plan(
        self,
        session_data_service: SessionDataService,
        start_page: Optional[int] = None,
    ) -> None:
        """
        対話プランの更新を行う
        """
        pass

    @abstractmethod
    def is_chat_ready(self, session_data_service: SessionDataService) -> bool:
        """
        チャットが準備できているかどうかを返す
        """
        pass


class GUIDialoguePlannerImpl(GUIDialoguePlannerInterface):
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        timeout_minutes: int = 10,
        max_num_questions_per_session: int = 3,
    ):
        self.llm_service = llm_service
        self.timeout_minutes = timeout_minutes
        self.model_name = model_name

        # sequential plannerを代入
        self.sequential_planner = LLMSequentialPlanner(
            llm_service=llm_service,
            model_name=model_name,
            max_num_questions_per_session=max_num_questions_per_session,
        )

    def init_session(
        self,
        session_data_service: SessionDataService,
        document_reader_result: DocumentReaderResult,
        dialogue_plan: DialoguePlan,
    ) -> None:
        """
        セッションIDを新規作成した際に1回だけ呼び出す
        セッションデータにドキュメントと対話計画を格納する
        """
        session_data = self._load_session_data(session_data_service)

        # 対話計画がない場合のみ初期化を行う
        if session_data.dialogue_plan is None:
            session_data.init_session(
                document_reader_result=document_reader_result,
                dialogue_plan=dialogue_plan,
            )
        self._save_session_data(session_data, session_data_service)

    def update_dialogue_plan(
        self,
        session_data_service: SessionDataService,
        start_page: Optional[int] = None,
    ) -> None:
        """
        対話プランの更新を行う
        ページ開始点を受け取ることが可能
        """
        session_data = self._load_session_data(session_data_service)

        # 対話プランの更新ステータスをin progressにする、この間はUIで待機中になる
        session_data.set_planning_status(PlanningStatus.IN_PROGRESS)
        self._save_session_data(session_data, session_data_service)

        try:
            dialogue_plan = self.sequential_planner.create_plan(
                session_data=session_data, start_page=start_page
            )
            session_data.dialogue_plan = dialogue_plan
            self._save_session_data(session_data, session_data_service)
        except Exception as e:
            logger.error(
                f"対話プランの更新に失敗しました: {e}。Fallback対話プランとしてデフォルト設定のまま次回の対話を開始します"
            )
            logger.error(traceback.format_exc())
        finally:
            # 基本的にはreadyとする
            session_data.set_planning_status(PlanningStatus.READY)
            self._save_session_data(session_data, session_data_service)

    def is_chat_ready(self, session_data_service: SessionDataService) -> bool:
        """
        定期的に呼び出される
        チャットが準備できているかどうかを返す
        """
        session_data = self._load_session_data(session_data_service)

        prev_status = session_data.planning_status
        curr_status = session_data.get_and_update_planning_status_with_timeout(
            timeout_seconds=self.timeout_minutes * 60
        )

        ready = (
            session_data.dialogue_plan is not None
            and session_data.document_reader_result is not None
            and curr_status == PlanningStatus.READY
        )

        # ステータスが変わったときだけ書き戻す
        if curr_status != prev_status:
            self._save_session_data(session_data, session_data_service)

        return ready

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
