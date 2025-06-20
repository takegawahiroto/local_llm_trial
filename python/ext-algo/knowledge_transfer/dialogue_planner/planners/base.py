from abc import ABC, abstractmethod

from ...core.dialogue_plan import DialoguePlan
from ...core.document import DocumentReaderResult
from ...core.session_data import SessionData


class BasePlanner(ABC):
    @abstractmethod
    def create_plan(self, **kwargs) -> DialoguePlan:
        pass


class BaseInitialPlanner(BasePlanner):
    """
    ドキュメントアップロード直後の初期計画立案モジュール

    TODO: アップロードした後と、計画立案をタスクとして分割し、
    将来的にセッションデータを入力とする形へと統一したい

    memo: dialogue planの中に作成時のmetadataは同梱する
    """

    @abstractmethod
    def create_plan(
        self, document_reader_result: DocumentReaderResult, **kwargs
    ) -> DialoguePlan:
        pass


class BaseSequentialPlanner(BasePlanner):
    """
    ドキュメントについて、すでに一回でも対話済みで、セッションデータがある場合の計画立案モジュール
    """

    @abstractmethod
    def create_plan(
        self, session_data: SessionData, start_page: int | None = None
    ) -> DialoguePlan:
        pass
