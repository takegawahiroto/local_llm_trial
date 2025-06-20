import inspect
from functools import wraps
from typing import Callable, Dict, List, Optional, Type

from pydantic import BaseModel, Field

from ...core.session_data import SessionData
from ...services.llm_v2 import LLMServiceAdapter
from ...utils.logger import get_logger

logger = get_logger(__name__)


class BackgroundTask(BaseModel):
    """バックグラウンドタスクの定義モデル"""

    name: str = Field(..., description="タスクの一意な名前")
    should_execute: Callable[[SessionData], bool] = Field(
        ..., description="タスク実行条件を判定する関数"
    )
    executor: Callable[[SessionData, LLMServiceAdapter], None] = Field(
        ..., description="タスクの実行関数"
    )
    description: Optional[str] = Field(None, description="タスクの説明")

    class Config:
        arbitrary_types_allowed = True  # 関数型を許可

    def should_execute(self, session_data: SessionData) -> bool:
        """条件関数を実行して結果を返す"""
        return self.should_execute(session_data)

    def execute(
        self, session_data: SessionData, llm_service: LLMServiceAdapter
    ) -> None:
        """タスクを実行する"""
        self.executor(session_data, llm_service)


class BackgroundTaskRegistry(BaseModel):
    """バックグラウンドタスクのレジストリ"""

    tasks: Dict[Type, List[BackgroundTask]] = Field(default_factory=dict)

    class Config:
        arbitrary_types_allowed = True

    def register(self, processor_class: Type, task: BackgroundTask) -> None:
        """特定のプロセッサクラスにタスクを登録する"""
        if processor_class not in self.tasks:
            self.tasks[processor_class] = []
        self.tasks[processor_class].append(task)

    def get_tasks(self, processor_class: Type) -> List[BackgroundTask]:
        """特定のプロセッサクラスに登録されたタスクを取得する"""
        return self.tasks.get(processor_class, [])


# グローバルタスクレジストリ
task_registry = BackgroundTaskRegistry()


def background_task(
    name: str,
    condition: Callable[[SessionData], bool],
    description: Optional[str] = None,
):
    """
    バックグラウンドタスクを登録するデコレータ

    Args:
        name: タスクの一意な名前
        condition: タスク実行条件を判定する関数
        description: タスクの説明 (オプション)

    Returns:
        デコレータ関数
    """

    def decorator(executor_func: Callable[[SessionData, LLMServiceAdapter], None]):
        @wraps(executor_func)
        def register_task(processor_class: Type):
            # 実行関数が適切な引数を持っているか検証
            task = BackgroundTask(
                name=name,
                should_execute=condition,
                executor=executor_func,
                description=description,
            )
            task_registry.register(processor_class, task)
            return processor_class

        return register_task

    return decorator


def register_as_background_task(
    name: str,
    condition: Callable[[SessionData], bool],
    description: Optional[str] = None,
):
    """
    クラスメソッドをバックグラウンドタスクとして登録するデコレータ

    Args:
        name: タスクの一意な名前
        condition: タスク実行条件を判定する関数
        description: タスクの説明 (オプション)

    Returns:
        デコレータ関数
    """

    def decorator(method):
        @wraps(method)
        def wrapper(self, *args, **kwargs):
            return method(self, *args, **kwargs)

        # メソッドにタスク情報を付加
        wrapper._is_background_task = True
        wrapper._task_name = name
        wrapper._task_condition = condition
        wrapper._task_description = description

        return wrapper

    return decorator
