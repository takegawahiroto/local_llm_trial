from typing import Any, Callable

from pydantic import BaseModel, Field

from ...core.session_data import SessionData
from .state_types import DialogueState


class TransitionContext(BaseModel):
    """遷移ルールのコンテキスト"""

    session_data: SessionData
    metadata: dict[str, Any]


class Transition(BaseModel):
    """遷移ルールの定義"""

    priority: int = Field(default=1, ge=1)
    to_state: DialogueState
    should_transition: Callable[[TransitionContext], bool]


class TransitionManager(BaseModel):
    """遷移ルールを集中管理するクラス

    状態ごとの遷移ルールの例：
    transitions: dict[DialogueState, list[Transition]] = {
        DialogueState.PERSONA_HEARING: [
            Transition(
                to_state=DialogueState.QUESTION_START,
                should_transition=lambda context: True,  # 常に次の状態へ
            )
        ],
        DialogueState.QUESTION: [
            Transition(
                to_state=DialogueState.SUPPLEMENTARY_CONFIRMATION,
                should_transition=self._question_to_supplementary_condition,
            ),
            # 他の遷移条件...
        ],
        # 他の状態の遷移ルール...
        }
    """

    transition_rules: dict[DialogueState, list[Transition]] = Field(
        default_factory=dict
    )

    def get_transitions(self, current_state: DialogueState) -> list[Transition]:
        """現在の状態から可能な遷移のリストを取得"""
        return self.transition_rules.get(current_state, [])

    def get_next_state(
        self, current_state: DialogueState, transition_context: TransitionContext
    ) -> DialogueState:
        """
        現在の状態から次の状態を決定する
        """
        transitions = self.get_transitions(current_state)

        # 優先度順にソート
        transitions.sort(key=lambda t: t.priority, reverse=True)

        # 条件に合う遷移を探す
        for transition in transitions:
            if transition.should_transition(transition_context):
                return transition.to_state

        # 条件に合う遷移がなければ現在の状態を維持
        return current_state
