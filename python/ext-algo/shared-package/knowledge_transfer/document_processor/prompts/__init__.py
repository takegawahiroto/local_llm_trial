from .knowledge_extraction import SYSTEM_PROMPT as system_prompt_knowledge_extraction
from .knowledge_extraction import (
    SYSTEM_PROMPT_WITHOUT_PARSED_TEXT as system_prompt_knowledge_extraction_without_parsed_text,
)
from .knowledge_modification import (
    SYSTEM_PROMPT as system_prompt_knowledge_modification,
)
from .question_creation import SYSTEM_PROMPT as system_prompt_question_creation
from .summarize import SYSTEM_PROMPT as system_prompt_summarize

__all__ = [
    "system_prompt_knowledge_extraction",
    "system_prompt_knowledge_extraction_without_parsed_text",
    "system_prompt_knowledge_modification",
    "system_prompt_question_creation",
    "system_prompt_summarize",
]
