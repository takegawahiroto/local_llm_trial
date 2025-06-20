import yaml

from knowledge_transfer.utils.llm import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)

from .base import PipelineContext, PipelineStep, StepResult


class QuestionGenerator(PipelineStep):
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
        return "5.question_generation"

    def process(self, context: PipelineContext) -> list[StepResult]:
        knowledge_results = context.step_results["3.knowledge_modification"]
        context_summary = context.step_results["4.summarize"][0].data["summary"]

        params = []
        input_params = []
        page_numbers = []

        for knowledge_result in knowledge_results:
            page_number = knowledge_result.page_numbers[0]
            knowledge = self.process_knowledge(knowledge_result.data)
            context_knowledge = yaml.dump(
                knowledge,
                allow_unicode=True,
                default_flow_style=False,
                sort_keys=False,
            )

            image_path = str(context.get_image_path(page_number))
            param = self.make_llm_param(context_knowledge, context_summary, image_path)
            params.append(param)
            input_params.append(
                {
                    "context_knowledge": context_knowledge,
                    "context_summary": context_summary,
                }
            )
            page_numbers.append(page_number)

        responses = self.llm_service.request_json_parallel(params, raise_exception=True)
        results = []
        for response, param, page_number, input_param in zip(
            responses, params, page_numbers, input_params
        ):
            result = StepResult(
                page_numbers=[page_number],
                data=response,
                input_param=input_param,
            )
            results.append(result)

        return results

    def process_knowledge(self, data: dict) -> dict:
        extracted_knowledge = data.get("抽出された知識", [])
        result = {}
        for topic in extracted_knowledge:
            topic_name = topic.get("トピック", "")
            knowledge_list = [item.get("知識", "") for item in topic.get("内容", [])]
            result[topic_name] = knowledge_list
        return result

    def make_llm_param(
        self, context_knowledge: str, context_summary: str, image_path: str
    ) -> LLMRequestParam:
        contents = [
            ImageContent(image_path=image_path),
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
            ),
            TextContent(text=f"資料のサマリー:\n\n{context_summary}"),
        ]

        messages = [
            LLMMessage(
                role="user",
                content=contents,
            )
        ]

        return LLMRequestParam(
            system=self.system_prompt,
            model=self.model,
            messages=messages,
        )
