"""
対話の状態一覧定義
"""

from enum import Enum


class DialogueState(int, Enum):
    """
    対話の状態を表す列挙型。
    """

    PERSONA_HEARING = 1
    GOAL_AGREEMENT = 2
    # QUESTION_START = 2
    QUESTION = 3
    SUPPLEMENTARY_CONFIRMATION = 4
    KNOWHOW_GENERATION = 5
    EXPERT_STORY_START = 6
    EXPERT_STORY = 7
    WRAPUP = 8
    SESSION_END = 9
    SIDE_STORY = 10
    
# ノウハウ抽出時に対話ログから除外するステート
EXCLUDE_STATES_ON_KNOWHOW_EXTRACTION = [
    DialogueState.PERSONA_HEARING,
    DialogueState.GOAL_AGREEMENT,
    DialogueState.EXPERT_STORY_START,
    DialogueState.WRAPUP,
    DialogueState.SESSION_END,
]
