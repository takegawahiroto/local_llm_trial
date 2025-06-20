import inspect
from abc import ABC, abstractmethod
from typing import Any

from ...core.chat_ui import UIResult
from ...core.session_data import SessionData
from ...services.llm_v2 import LLMModel, LLMServiceAdapter
from ...utils.logger import get_logger
from .background_task import BackgroundTask, task_registry

logger = get_logger(__name__)


class BaseStateProcessor(ABC):
    """
    ステートごとに対話処理を行うベースクラス

    注意すべきは、ステート遷移後に初めて実行されるのは generate_response 関数の方である
    process_input 関数では、状態遷移判断に必要なメタデータを返すような設計を取る
    """

    def __init__(
        self, llm_service_adapter: LLMServiceAdapter, model_mapping: dict[LLMModel, str]
    ):
        self.llm_service_adapter = llm_service_adapter
        self.model_mapping = model_mapping
        self._register_background_tasks()

    def get_model_name(self, model: LLMModel) -> str:
        if model not in self.model_mapping:
            raise ValueError(f"モデル {model} はモデルマッピングに存在しません")
        return self.model_mapping[model]

    def _register_background_tasks(self) -> None:
        """バックグラウンドタスクとしてマークされたメソッドを登録する"""
        for name, method in inspect.getmembers(
            self.__class__, predicate=inspect.isfunction
        ):
            if hasattr(method, "_is_background_task") and method._is_background_task:
                # メソッドをタスクとして登録
                method_ref = method  # クロージャの問題を回避するためローカル変数に保存

                # メソッドを呼び出す実行関数
                def create_executor(method_ref):
                    return lambda session_data, llm_service: method_ref(
                        self, session_data
                    )

                task = BackgroundTask(
                    name=method._task_name,
                    should_execute=method._task_condition,
                    executor=create_executor(method_ref),
                    description=method._task_description,
                )
                task_registry.register(self.__class__, task)

    @abstractmethod
    def process_input(self, session_data: SessionData) -> dict[str, Any] | None:
        """
        TODO:
        当初、疎結合にしたかったが
        相変わらずこの関数の中でセッションデータの更新を行ってしまうロジックにならざるを得ない状態

        ユーザー入力を処理し、次の発話生成に必要なメタデータがあればそれを受け渡す

        Args:
            session_data: 対話コンテキスト（状態、質問情報、LLMサービスなど）

        Returns:
            状態遷移の判断に必要なメタデータ
        """
        pass

    @abstractmethod
    def generate_response(
        self, session_data: SessionData, metadata: dict[str, Any]
    ) -> UIResult:
        """
        現在の状態をもとに、UIに必要な結果を生成する

        Args:
            session_data: 対話コンテキスト（状態、質問情報、LLMサービスなど）
            metadata:
                発話生成判断に必要なデータ。

                TODO:
                process_inputの状況により、発話生成の挙動を変える必要がある
                本来的にはステートを分割すべきだが、ステート数が増えると複雑になるため検討が必要

        Returns:
            UIに必要な結果
        """
        pass

    def run_background_tasks(self, session_data: SessionData) -> None:
        """このプロセッサに登録されたバックグラウンドタスクを実行する"""
        tasks = task_registry.get_tasks(self.__class__)

        for task in tasks:
            if task.should_execute(session_data):
                logger.info(f"バックグラウンドタスク '{task.name}' を実行します")
                task.execute(session_data, self.llm_service_adapter)
                logger.info(f"バックグラウンドタスク '{task.name}' が完了しました")
