from ...core.dialogue_plan import DialoguePlan
from ...core.session_data import SessionData
from ..state.state_types import DialogueState
from ..state.transition import Transition, TransitionContext, TransitionManager

# Maximum allowed turns for certain stages
MAX_TURN_PER_QUESTION = 4
MAX_TURN_KNOWHOW_MODIFICATION = 2
SATISFACTION_SCORE_THRESHOLD = 3


def get_transition_manager() -> TransitionManager:
    """TransitionManagerを作成し、全ての遷移ルールを設定する"""
    manager = TransitionManager()

    # PERSONA_HEARING transitions
    manager.transition_rules[DialogueState.PERSONA_HEARING] = [
        Transition(
            to_state=DialogueState.QUESTION_START,
            should_transition=_is_persona_info_completed,
        )
    ]

    # QUESTION_START transitions
    manager.transition_rules[DialogueState.QUESTION_START] = [
        Transition(
            to_state=DialogueState.QUESTION,
            should_transition=_is_question_start_allowed,
        )
    ]

    # QUESTION transitions
    manager.transition_rules[DialogueState.QUESTION] = [
        Transition(
            to_state=DialogueState.QUESTION,
            should_transition=_should_transition_to_next_question,
            priority=3,  # 最優先：次の質問に移動
        ),
        Transition(
            to_state=DialogueState.SUPPLEMENTARY_CONFIRMATION,
            should_transition=_should_transition_to_supplementary,
            priority=2,  # 次に優先：補足確認に移動
        ),
        Transition(
            to_state=DialogueState.DEEP_DIVE_QUESTION,
            should_transition=_should_transition_to_deep_dive,
            priority=1,  # 最後：深掘り質問に移動
        ),
    ]

    # DEEP_DIVE_QUESTION transitions
    manager.transition_rules[DialogueState.DEEP_DIVE_QUESTION] = [
        Transition(
            to_state=DialogueState.QUESTION,
            should_transition=_should_transition_to_next_question,
            priority=2,  # 次の質問への遷移を優先
        ),
        Transition(
            to_state=DialogueState.SUPPLEMENTARY_CONFIRMATION,
            should_transition=_should_transition_to_supplementary,
            priority=1,
        ),
    ]

    # SUPPLEMENTARY_CONFIRMATION transitions
    manager.transition_rules[DialogueState.SUPPLEMENTARY_CONFIRMATION] = [
        Transition(
            to_state=DialogueState.KNOWHOW_GENERATION,
            should_transition=_should_transition_to_knowhow_generation,
        )
    ]

    # KNOWHOW_GENERATION transitions
    manager.transition_rules[DialogueState.KNOWHOW_GENERATION] = [
        Transition(
            to_state=DialogueState.QUESTION,
            should_transition=_should_continue_to_next_question,
            priority=2,  # Higher priority than EXPERT_STORY_START
        ),
        Transition(
            to_state=DialogueState.EXPERT_STORY_START,
            should_transition=_should_transition_to_expert_story_start,
            priority=1,
        ),
    ]

    # EXPERT_STORY_START transitions
    manager.transition_rules[DialogueState.EXPERT_STORY_START] = [
        Transition(
            to_state=DialogueState.EXPERT_STORY,
            should_transition=_is_expert_story_start_allowed,
            priority=2,
        ),
        Transition(
            to_state=DialogueState.WRAPUP,
            should_transition=_is_expert_story_start_rejected,
            priority=1,
        ),
    ]

    # EXPERT_STORY transitions
    manager.transition_rules[DialogueState.EXPERT_STORY] = [
        Transition(
            to_state=DialogueState.WRAPUP,
            should_transition=_is_last_expert_story_message,
        )
    ]

    # WRAPUP transitions - always final
    # No transitions from WRAPUP, it's a terminal state

    # SESSION_END transitions - always final
    # No transitions from SESSION_END, it's a terminal state

    return manager


# Helper functions for transition conditions
def _is_persona_info_completed(context: TransitionContext) -> bool:
    """ペルソナ情報が完了したかどうかを判定"""
    if "is_persona_info_completed" in context.metadata:
        return context.metadata["is_persona_info_completed"]
    return True


def _is_question_start_allowed(context: TransitionContext) -> bool:
    """質問開始の許可が得られたかどうかを判定"""
    # Check if the handler has added the result to metadata
    if "is_question_start_allowed" in context.metadata:
        return context.metadata["is_question_start_allowed"]
    else:
        return False


def _is_question_satisfeid(context: TransitionContext) -> bool:
    """質問が満足されているかどうかを判定"""
    is_satisfied = context.metadata.get("is_satisfied", False)
    is_unanswerable = context.metadata.get("is_unanswerable", False)
    max_turns_reached = context.metadata.get("max_turns_reached", False)
    return is_satisfied or is_unanswerable or max_turns_reached


def _should_transition_to_next_question(context: TransitionContext) -> bool:
    """質問から次の質問に遷移すべきかどうかを判定"""
    session_data: SessionData = context.session_data
    dialogue_plan: DialoguePlan = session_data.dialogue_plan

    # Get the current page's questions
    current_page = dialogue_plan.get_page_name_from_doc_idx(
        session_idx=session_data.cur_session_idx, doc_idx=session_data.cur_doc_idx
    )
    q_list = dialogue_plan.get_questions_by_page(
        session_idx=session_data.cur_session_idx, page_name=current_page
    )

    # 満足条件を満たしていて、かつ次の質問がある場合
    is_satisfied = context.metadata.get("is_satisfied", False)
    is_unanswerable = context.metadata.get("is_unanswerable", False)
    max_turns_reached = context.metadata.get("max_turns_reached", False)

    condition_met = is_satisfied or is_unanswerable or max_turns_reached
    has_next_question = session_data.cur_q_idx < len(q_list) - 1

    return condition_met and has_next_question


def _should_transition_to_deep_dive(context: TransitionContext) -> bool:
    """質問フェーズから深掘り質問フェーズに遷移すべきかどうかを判定"""
    # is_satisfied がない、または False の場合は深掘り質問に移行
    is_satisfied = context.metadata.get("is_satisfied", False)
    is_unanswerable = context.metadata.get("is_unanswerable", False)
    max_turns_reached = context.metadata.get("max_turns_reached", False)

    # 満足していない場合は深掘りする
    return not (is_satisfied or is_unanswerable or max_turns_reached)


def _should_transition_to_supplementary(context: TransitionContext) -> bool:
    """質問フェーズから補足フェーズに遷移すべきかどうかを判定"""
    # Check if the handler has added the result to metadata
    if "should_transition_to_supplementary" in context.metadata:
        return context.metadata["should_transition_to_supplementary"]

    session_data: SessionData = context.session_data
    dialogue_plan: DialoguePlan = session_data.dialogue_plan

    # Get the current page's questions
    current_page = dialogue_plan.get_page_name_from_doc_idx(
        session_idx=session_data.cur_session_idx, doc_idx=session_data.cur_doc_idx
    )
    q_list = dialogue_plan.get_questions_by_page(
        session_idx=session_data.cur_session_idx, page_name=current_page
    )

    # If all questions are completed for current page
    return session_data.cur_q_idx >= len(q_list)


def _should_transition_to_knowhow_generation(context: TransitionContext) -> bool:
    """補足フェーズからノウハウ生成フェーズに遷移すべきかどうかを判定"""
    # Check if the handler has added the result to metadata
    if "should_transition_to_knowhow_generation" in context.metadata:
        return context.metadata["should_transition_to_knowhow_generation"]

    # Check if satisfaction score from metadata meets threshold
    if "satisfaction_score" in context.metadata:
        return context.metadata["satisfaction_score"] >= SATISFACTION_SCORE_THRESHOLD

    # Check if user act indicates "回答拒否"
    if "act_detection_result" in context.metadata:
        return context.metadata["act_detection_result"] == "回答拒否"

    # Check if max turns reached
    session_data: SessionData = context.session_data
    is_max_turns_reached = (
        len(
            [
                message
                for message in session_data.messages
                if message.state == DialogueState.SUPPLEMENTARY_CONFIRMATION
                and message.doc_idx == session_data.cur_doc_idx
                and message.session_idx == session_data.cur_session_idx
                and message.role == "assistant"
            ]
        )
        >= MAX_TURN_PER_QUESTION
    )

    return is_max_turns_reached


def _should_continue_to_next_question(context: TransitionContext) -> bool:
    """次の質問に進むべきかどうかを判定"""
    # If explicitly marked in metadata
    if "should_continue_to_next_question" in context.metadata:
        return context.metadata["should_continue_to_next_question"]

    session_data: SessionData = context.session_data
    dialogue_plan: DialoguePlan = session_data.dialogue_plan

    # Check if we have more documents to process in this session
    # and we're not at the end of the current document
    return session_data.cur_doc_idx is not None and session_data.cur_doc_idx < len(
        dialogue_plan.get_page_list(session_idx=session_data.cur_session_idx)
    )


def _should_transition_to_expert_story_start(context: TransitionContext) -> bool:
    """エキスパートストーリーフェーズに遷移すべきかどうかを判定"""
    # If explicitly marked in metadata
    if "should_transition_to_expert_story_start" in context.metadata:
        return context.metadata["should_transition_to_expert_story_start"]

    session_data: SessionData = context.session_data
    dialogue_plan: DialoguePlan = session_data.dialogue_plan

    # Check if we're at the end of all documents for this session
    return (
        session_data.cur_doc_idx
        is None  # Already set to None in KnowhowGenerationStageHandler
        or session_data.cur_doc_idx
        >= len(dialogue_plan.get_page_list(session_idx=session_data.cur_session_idx))
    )


def _is_expert_story_start_allowed(context: TransitionContext) -> bool:
    """エキスパートストーリーの開始が許可されたかどうかを判定"""
    # If explicitly marked in metadata
    if "is_expert_story_start_allowed" in context.metadata:
        return context.metadata["is_expert_story_start_allowed"]

    # Check the status for response messages in the EXPERT_STORY_START state
    session_data: SessionData = context.session_data
    filtered_messages = [
        message
        for message in session_data.messages
        if (
            message.session_idx == session_data.cur_session_idx
            and message.state == DialogueState.EXPERT_STORY_START
            and message.content != ""
        )
    ]

    return len(filtered_messages) > 0


def _is_expert_story_start_rejected(context: TransitionContext) -> bool:
    """エキスパートストーリーの開始が拒否されたかどうかを判定"""
    # If explicitly marked in metadata
    if "is_expert_story_start_rejected" in context.metadata:
        return context.metadata["is_expert_story_start_rejected"]

    # If we know it's allowed, it's definitely not rejected
    if "is_expert_story_start_allowed" in context.metadata:
        return context.metadata["is_expert_story_start_allowed"] == False

    return False  # Default to not rejected if we don't have enough info


def _is_last_expert_story_message(context: TransitionContext) -> bool:
    """エキスパートストーリーの最後のメッセージかどうかを判定"""
    # If explicitly marked in metadata
    if "is_last_expert_story_message" in context.metadata:
        return context.metadata["is_last_expert_story_message"]

    # Check remaining_turns in status
    session_data: SessionData = context.session_data
    return session_data.remaining_turns == 1
