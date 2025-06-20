from abc import ABC, abstractmethod

from knowledge_transfer.utils.llm import LLMMessage, LLMServiceAdapter


class BaseComponent(ABC):
    """対話システムの基本コンポーネントを表す抽象基底クラス。

    このクラスは対話システムの各ステージ（質問、ペルソナ聴取、まとめなど）の
    共通インターフェースを定義します。各具象クラスは特定の対話ステージの振る舞いを実装します。

    1. ステートフル設計: 各コンポーネントは自身の状態を保持し、対話の進行に応じて更新します
    2. 状態の永続化: 対話の中断・再開に対応するため、状態のシリアライズ/デシリアライズを可能にします
    3. 段階的な対話進行: update_statusメソッドによって対話の進行を制御します
    """

    def __init__(self, **kwargs):
        pass

    @abstractmethod
    def play(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ) -> dict[str, str]:
        """対話における発話を生成します。

        Args:
            llm_service: LLMサービスのアダプター
            messages: これまでの対話履歴
            interviewer_prompt: インタビュアーのシステムプロンプト
            reviewer_prompt: レビュアーのシステムプロンプト

        Returns:
            dict[str, str]: 生成された発話を含む辞書
            例: {"content": "生成された発話", "additional_info": "追加情報"}
        """
        pass

    @abstractmethod
    def update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict[str, str],
    ) -> bool:
        """対話の進行状態を更新し、次のステージへの移行を判断します。

        Args:
            llm_service: LLMサービスのアダプター
            messages: これまでの対話履歴
            interviewer_prompt: インタビュアーのシステムプロンプト
            reviewer_prompt: レビュアーのシステムプロンプト
            dialogue_info: 対話に関する追加情報

        Returns:
            bool: 次のステージに進むべきかどうかを示すフラグ
        """
        pass

    def output_status(self, **kwargs) -> dict[str, any]:
        """コンポーネントの現在の状態をシリアライズ可能な形式で出力します。

        この関数は対話の中断・再開をサポートするために使用され、
        コンポーネントの状態を永続化可能な形式で保存します。

        Args:
            **kwargs: 追加のパラメータ（実装依存）

        Returns:
            dict[str, any]: コンポーネントの状態を表す辞書
            例: {"current_idx": 1, "repeat_count": 0, "persona_info": {...}}
        """
        return {}

    def input_status(self, **kwargs):
        """保存された状態をコンポーネントに復元します。

        output_statusで保存された状態を使用して、コンポーネントの
        内部状態を復元します。対話の再開時に使用されます。

        Args:
            **kwargs: output_statusで保存された状態を含む辞書
        """
        pass
