import time

from ...core.chat_ui import UIResult
from ...core.session_data import SessionData
from ...services.llm_v2 import LLMServiceAdapter
from ...utils.logger import get_logger
from .dialogue_agent_interface import DialogueAgentInterface

logger = get_logger(__name__)


class DialogueAgentMock(DialogueAgentInterface):
    """
    DialogueAgentのモック実装。
    テスト用にシンプルなダミー応答を返す。
    """

    def __init__(self, llm_service_adapter: LLMServiceAdapter):
        super().__init__(llm_service_adapter)
        self.response_count = 0

    def run(self, session_data: SessionData) -> UIResult:
        """
        セッションデータをもとにダミーの応答を返す

        Args:
            session_data: セッションデータ

        Returns:
            UIに必要な結果
        """
        self.response_count += 1
        response = f"モック応答 #{self.response_count}を受け取りました。"
        return UIResult(
            response=response,
            display_text=response,
            metadata={
                "is_mock": True,
                "current_state": session_data.cur_state,
                "response_count": self.response_count,
            },
        )

    def run_background_tasks(self, session_data: SessionData) -> None:
        """
        対話のバックグラウンドタスクを実行する
        """
        time.sleep(1)
        return
