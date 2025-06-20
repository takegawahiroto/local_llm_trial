import yaml

from knowledge_transfer.utils.llm import (
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)

from .base import PipelineContext, PipelineStep, StepResult


class Summarizer(PipelineStep):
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
        return "4.summarize"

    def process(self, context: PipelineContext) -> list[StepResult]:
        knowledge_results = context.step_results["3.knowledge_modification"]
        page_numbers = list(
            set(sum([result.page_numbers for result in knowledge_results], []))
        )
        combined_knowledge = self.combine_knowledge(knowledge_results)
        context_knowledge = yaml.dump(
            combined_knowledge,
            allow_unicode=True,
            default_flow_style=False,
            sort_keys=False,
        )
        param = self.make_llm_param(context_knowledge)
        response = self.llm_service.request(param)
        return [
            StepResult(
                data={"summary": response},
                page_numbers=page_numbers,
                input_param={
                    "context_knowledge": context_knowledge,
                },
            )
        ]

    def combine_knowledge(self, knowledge_results: list[dict]) -> dict:
        combined_knowledge = {}
        for knowledge_result in knowledge_results:
            knowledge = knowledge_result.data
            topic2knowledge = self.process_knowledge(knowledge)
            combined_knowledge.update(topic2knowledge)
        return combined_knowledge

    def process_knowledge(self, data: dict) -> dict:
        extracted_knowledge = data.get("抽出された知識", [])
        result = {}
        for topic in extracted_knowledge:
            topic_name = topic.get("トピック", "")
            knowledge_list = [item.get("知識", "") for item in topic.get("内容", [])]
            result[topic_name] = knowledge_list
        return result

    def make_llm_param(self, context_knowledge: str) -> LLMRequestParam:
        messages = [
            LLMMessage(
                role="user",
                content=[
                    TextContent(
                        text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
                    )
                ],
            )
        ]

        return LLMRequestParam(
            system=self.system_prompt,
            model=self.model,
            messages=messages,
        )
