from abc import ABC, abstractmethod

from ...core.chat_ui import UIResult
from ...core.session_data import SessionData
from ...services.llm_v2 import LLMServiceAdapter


class DialogueAgentInterface(ABC):
    """
    対話エージェントのインターフェース

    重要な原則：対話エージェントは対話に関する内部状態をインスタンスの中に保持しないこと
    対話の実行はsession_dataを引数として受け取り、結果を返す設計にする
    """

    def __init__(self, llm_service_adapter: LLMServiceAdapter):
        self.llm_service_adapter = llm_service_adapter

    @abstractmethod
    def run(self, session_data: SessionData) -> UIResult:
        """ユーザーのメッセージに対して回答を生成する"""
        pass

    @abstractmethod
    def run_background_tasks(self, session_data: SessionData) -> None:
        """対話のバックグラウンドタスクを実行する"""
        pass
