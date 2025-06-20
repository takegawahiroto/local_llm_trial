from ...services.llm_v2 import LLMModel, LLMServiceAdapter
from ..state.state_processor import BaseStateProcessor
from ..state.state_types import DialogueState
from .processors import (
    ExpertStoryProcessor,
    ExpertStoryStartProcessor,
    GoalAgreementProcessor,
    KnowhowGenerationProcessor,
    PersonaHearingProcessor,
    QuestionProcessor,
    QuestionStartProcessor,
    SessionEndProcessor,
    SupplementaryConfirmationProcessor,
    WrapupProcessor,
    SideStoryProcessor
)


def get_state_processor(
    state: DialogueState,
    llm_service_adapter: LLMServiceAdapter,
    model_mapping: dict[LLMModel, str],
) -> BaseStateProcessor:
    """
    状態に対応するStateProcessorを取得する

    Args:
        state: 対話状態

    Returns:
        対応するStateProcessor
    """
    processors = {
        DialogueState.PERSONA_HEARING: PersonaHearingProcessor(
            llm_service_adapter, model_mapping
        ),
        # DialogueState.QUESTION_START: QuestionStartProcessor(
        #     llm_service_adapter, model_mapping
        # ),
        DialogueState.GOAL_AGREEMENT: GoalAgreementProcessor(
            llm_service_adapter, model_mapping
        ),
        DialogueState.QUESTION: QuestionProcessor(llm_service_adapter, model_mapping),
        DialogueState.SUPPLEMENTARY_CONFIRMATION: SupplementaryConfirmationProcessor(
            llm_service_adapter, model_mapping
        ),
        DialogueState.KNOWHOW_GENERATION: KnowhowGenerationProcessor(
            llm_service_adapter, model_mapping
        ),
        DialogueState.EXPERT_STORY_START: ExpertStoryStartProcessor(
            llm_service_adapter, model_mapping
        ),
        DialogueState.EXPERT_STORY: ExpertStoryProcessor(
            llm_service_adapter, model_mapping
        ),
        DialogueState.WRAPUP: WrapupProcessor(llm_service_adapter, model_mapping),
        DialogueState.SESSION_END: SessionEndProcessor(
            llm_service_adapter, model_mapping
        ),
        DialogueState.SIDE_STORY: SideStoryProcessor(llm_service_adapter, model_mapping)
    }

    if state not in processors:
        raise ValueError(f"No processor defined for state: {state}")

    return processors[state]
