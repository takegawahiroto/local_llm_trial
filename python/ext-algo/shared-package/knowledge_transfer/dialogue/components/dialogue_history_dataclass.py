import json
from typing import Any, Literal

from knowledge_transfer.utils.llm import LLMMessage


class DialogueHistory:
    def __init__(self, json_path: str | None = None, override_history: bool = False):
        """対話履歴を管理するクラスの初期化

        Args:
            json_path (str | None): 対話履歴を保存/読み込むJSONファイルのパス
            override_history (bool): Trueの場合、既存の履歴を無視して新規作成
        """
        # 基本属性の初期化
        self._initialize_attributes()

        # 保存先パスの設定
        self.json_path = json_path

        # 既存の履歴の読み込み（条件を満たす場合のみ）
        if self._should_load_history(json_path, override_history):
            self.load()

    def __str__(self) -> str:
        return f"DialogueHistory(json_path={self.json_path}, messages={self.messages}, current_stage_index={self.current_stage_index}, stage_info={self.stage_info}, output_knowhow={self.output_knowhow}, output_knowhow_format={self.output_knowhow_format})"

    def _initialize_attributes(self) -> None:
        """基本属性を初期化するメソッド"""
        self.messages: list[LLMMessage] = []
        self.current_stage_index: int = 0
        self.stage_info: list[dict[str, Any]] | None = None
        self.output_knowhow: dict | None = None
        self.output_knowhow_format: Literal["topic_based", "qa_based"] | None = None

    def _should_load_history(
        self, json_path: str | None, override_history: bool
    ) -> bool:
        """履歴を読み込むべきかどうかを判定するメソッド"""
        return json_path is not None and not override_history

    def to_dict(self) -> dict:
        return {
            "messages": [message.model_dump() for message in self.messages],
            "current_stage_index": self.current_stage_index,
            "stage_info": self.stage_info,
            "output_knowhow": self.output_knowhow,
            "output_knowhow_format": self.output_knowhow_format,
        }

    def from_dict(self, data: dict) -> None:
        self.messages = [LLMMessage(**message) for message in data["messages"]]
        self.current_stage_index = data["current_stage_index"]
        self.stage_info = data["stage_info"]
        self.output_knowhow = data["output_knowhow"]
        self.output_knowhow_format = data["output_knowhow_format"]

    def load(self) -> None:
        if self.json_path is None:
            return
        try:
            with open(self.json_path, "r") as f:
                data = json.load(f)
            self.from_dict(data)
        except FileNotFoundError:
            # 新規ファイルの場合は空の状態のまま
            pass

    def save(self) -> None:
        if self.json_path is None:
            return
        with open(self.json_path, "w") as f:
            json.dump(self.to_dict(), f, indent=2, ensure_ascii=False)

    def append_message_with_status(
        self,
        role: str,
        content: str,
        current_stage_index: int,
        stage_info: list[dict[str, Any]],
    ) -> None:
        """メッセージとステージインデックスを同時に追加するメソッド"""
        self.messages.append(
            LLMMessage(
                role=role,
                content=content,
            )
        )
        self.current_stage_index = current_stage_index
        self.stage_info = stage_info

    def append_message(self, role: str, content: str) -> None:
        self.messages.append(
            LLMMessage(
                role=role,
                content=content,
            )
        )
