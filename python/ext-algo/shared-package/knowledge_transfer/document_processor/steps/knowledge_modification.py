from pydantic import BaseModel, ConfigDict, Field

from knowledge_transfer.utils.llm import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)

from .base import PipelineContext, PipelineStep, StepResult


class KnowledgeItem(BaseModel):
    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    id: str
    content: str = Field(..., alias="知識")
    modified_reason: str | None = Field(default=None, alias="修正理由")
    content_before: str | None = Field(default=None, alias="修正前")


class KnowledgeGroup(BaseModel):
    """
    特定のページから得られたノウハウの型
    トピックごとに箇条書きでまとめられている
    """

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    topic: str = Field(alias="トピック")
    knowledge_items: list[KnowledgeItem] = Field(default_factory=list, alias="内容")


class KnowledgeGroupList(BaseModel):
    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    knowledge_groups: list[KnowledgeGroup] = Field(
        default_factory=list, alias="抽出された知識"
    )

    def to_text(self) -> str:
        result = ""
        for knowledge_group in self.knowledge_groups:
            # トピック名を明示的に示す
            result += f"トピック: {knowledge_group.topic}\n"
            for knowledge_item in knowledge_group.knowledge_items:
                # 知識項目のIDとコンテンツを明示的に示す
                result += f"  知識ID: {knowledge_item.id}\n"
                result += f"  知識内容: {knowledge_item.content}\n"
                result += "\n"
            result += "---\n"
        return result

    def get_filtered_knowledge(self) -> "KnowledgeGroupList":
        """空のcontentを持つitemと、その結果itemが空になったtopicを削除したモデルを返す"""
        filtered_groups = []

        for knowledge_group in self.knowledge_groups:
            # 空でないcontentを持つitemのみをフィルタ
            filtered_items = [
                item for item in knowledge_group.knowledge_items if item.content.strip()
            ]

            # フィルタ後にitemが残っているtopicのみを保持
            if filtered_items:
                filtered_groups.append(
                    KnowledgeGroup(
                        topic=knowledge_group.topic, knowledge_items=filtered_items
                    )
                )

        return KnowledgeGroupList(knowledge_groups=filtered_groups)


class ProcessedKnowledge(BaseModel):
    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    topics: dict[str, list[KnowledgeItem]] = Field(
        default_factory=dict, alias="トピック"
    )

    def to_text(self) -> str:
        result = ""
        for topic_name, knowledge_items in self.topics.items():
            # トピック名を明示的に示す
            result += f"トピック: {topic_name}\n"
            for knowledge_item in knowledge_items:
                # 知識項目のIDとコンテンツを明示的に示す
                result += f"  知識ID: {knowledge_item.id}\n"
                result += f"  知識内容: {knowledge_item.content}\n"
                result += "\n"
            result += "---\n"
        return result

    def get_filtered_knowledge(self) -> "ProcessedKnowledge":
        """空のcontentを持つitemと、その結果itemが空になったtopicを削除したモデルを返す"""
        filtered_topics = {}

        for topic_name, knowledge_items in self.topics.items():
            # 空でないcontentを持つitemのみをフィルタ
            filtered_items = [item for item in knowledge_items if item.content.strip()]

            # フィルタ後にitemが残っているtopicのみを保持
            if filtered_items:
                filtered_topics[topic_name] = filtered_items

        return ProcessedKnowledge(topics=filtered_topics)


class KnowledgeModifier(PipelineStep):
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
        return "3.knowledge_modification"

    def process(self, context: PipelineContext) -> list[StepResult]:
        results = []
        knowledge_results = context.step_results["2.knowledge_extraction"]

        params = []
        input_params = []
        page_numbers = []

        for knowledge_result in knowledge_results:
            page_number = knowledge_result.page_numbers[0]
            processed_knowledge = self.process_knowledge(knowledge_result.data)
            context_knowledge = processed_knowledge.to_text()
            image_path = str(context.get_image_path(page_number))
            param = self.make_llm_param(context_knowledge, image_path)
            params.append(param)
            input_params.append(
                {
                    "processed_knowledge": processed_knowledge.model_dump(
                        exclude_none=True
                    ),
                    "context_knowledge": context_knowledge,
                    "knowledge_data": knowledge_result.data,
                    "image_path": image_path,
                }
            )
            page_numbers.append(page_number)

        responses = self.llm_service.request_json_parallel(params, raise_exception=True)
        for response, param, page_number, input_param in zip(
            responses, params, page_numbers, input_params
        ):
            modified_knowledge = response
            processed_knowledge = KnowledgeGroupList(
                **input_param["processed_knowledge"]
            )

            # Update knowledge items based on modifications
            if "updates" in modified_knowledge:
                for update in modified_knowledge["updates"]:
                    knowledge_id = update["id"]
                    new_content = update["修正後"]

                    # Find and update the matching knowledge item
                    for knowledge_group in processed_knowledge.knowledge_groups:
                        for item in knowledge_group.knowledge_items:
                            if item.id == knowledge_id:
                                item.content_before = item.content
                                item.content = new_content
                                item.modified_reason = update["修正理由"]
                                break

            new_knowledge = processed_knowledge.get_filtered_knowledge()
            knowledge_data_modified = input_param["knowledge_data"].copy()
            knowledge_data_modified.update(
                new_knowledge.model_dump(exclude_none=True, by_alias=True)
            )

            result = StepResult(
                page_numbers=[page_number],
                data=knowledge_data_modified,
                input_param=input_param,
            )
            results.append(result)

        return results

    def process_knowledge(self, data: dict) -> KnowledgeGroupList:
        extracted_knowledge = data.get("抽出された知識", [])
        groups = []
        for topic_idx, topic in enumerate(extracted_knowledge):
            topic_id = chr(65 + topic_idx)  # A, B, C...
            topic_name = topic.get("トピック", "")
            knowledge_items = []

            for knowledge_idx, item in enumerate(topic.get("内容", []), 1):
                knowledge_id = f"{topic_id}-{knowledge_idx}"  # A-1, A-2, B-1...
                knowledge_content = item.get("知識", "")
                knowledge_items.append(
                    KnowledgeItem(id=knowledge_id, content=knowledge_content)
                )

            groups.append(
                KnowledgeGroup(topic=topic_name, knowledge_items=knowledge_items)
            )

        return KnowledgeGroupList(knowledge_groups=groups)

    def make_llm_param(
        self,
        context_knowledge: str,
        target_image_path: str,
        parsed_text: str | None = None,
    ) -> LLMRequestParam:
        content = []
        content.append(ImageContent(image_path=target_image_path))
        if parsed_text is not None:
            content.append(
                TextContent(text=f"文書から抽出されたテキスト:\n\n{parsed_text}")
            )

        content.append(TextContent(text=f"抽出されたノウハウ:\n\n{context_knowledge}"))

        messages = [LLMMessage(role="user", content=content)]
        return LLMRequestParam(
            system=self.system_prompt,
            model=self.model,
            messages=messages,
        )
