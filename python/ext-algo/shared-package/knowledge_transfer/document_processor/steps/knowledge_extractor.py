from knowledge_transfer.utils.llm import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)
from knowledge_transfer.utils.logger import get_logger

from .base import PipelineContext, PipelineStep, StepResult

logger = get_logger(__name__)


class KnowledgeExtractor(PipelineStep):
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        system_prompt: str,
        model: str | None = None,
    ):
        self.llm_service = llm_service
        self.system_prompt = system_prompt
        self.model = model

    @property
    def step_name(self) -> str:
        return "2.knowledge_extraction"

    def process(self, context: PipelineContext) -> list[StepResult]:
        results = []
        params = []
        page_numbers = []

        # text_extractionの結果があれば使用し、なければNoneとして処理
        text_results = context.step_results.get("1.text_extraction", [])
        text_dict = {
            result.page_numbers[0]: result.data.get("parsed_text")
            for result in text_results
        }

        for page_number in context.page_numbers:
            logger.info(f"processing page {page_number}")
            text = text_dict.get(page_number)
            image_path = str(context.get_image_path(page_number))
            param = self.make_llm_param(text, image_path)
            params.append(param)
            page_numbers.append(page_number)

        responses = self.llm_service.request_json_parallel(params, raise_exception=True)

        for knowledge, page_number in zip(responses, page_numbers):
            result = StepResult(
                page_numbers=[page_number],
                data=knowledge,
            )
            results.append(result)

        return results

    def make_llm_param(
        self, parsed_text: str | None, image_path: str
    ) -> LLMRequestParam:
        content = []
        content.append(ImageContent(image_path=image_path))
        if parsed_text:
            content.append(TextContent(text=parsed_text))

        messages = [LLMMessage(role="user", content=content)]
        return LLMRequestParam(
            system=self.system_prompt,
            model=self.model,
            messages=messages,
        )
