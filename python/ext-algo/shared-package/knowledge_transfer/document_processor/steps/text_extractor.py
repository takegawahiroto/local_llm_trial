import json
from pathlib import Path

from pydantic import BaseModel, Field

from knowledge_transfer.utils.llm import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)

from .base import PipelineContext, PipelineStep, StepResult


class ParsedText(BaseModel):
    """
    PDFから抽出されたテキストを表すモデル
    """

    pages: dict[int, str] = Field(
        default_factory=dict, description="ページ番号と該当ページのテキストの辞書"
    )

    def to_json_file(self, path: Path | str):
        with open(path, "w", encoding="utf-8") as f:
            json.dump(
                self.model_dump(exclude_defaults=True), f, ensure_ascii=False, indent=2
            )

    @classmethod
    def from_json_file(cls, path: Path | str):
        with open(path, "r", encoding="utf-8") as f:
            return cls.model_validate_json(f.read())


class TextExtractor(PipelineStep):
    @property
    def step_name(self) -> str:
        return "1.text_extraction"

    def process(self, context: PipelineContext) -> list[StepResult]:
        if context.pdf_text_path:
            parsed_text = ParsedText.from_json_file(context.pdf_text_path)
        else:
            parsed_text = ParsedText()
        step_results = []

        for page_number in context.page_numbers:
            text = parsed_text.pages.get(page_number, None)
            step_results.append(
                StepResult(
                    page_numbers=[page_number],
                    data={"parsed_text": text},
                )
            )
        return step_results
