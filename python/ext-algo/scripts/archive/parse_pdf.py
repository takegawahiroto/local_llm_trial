"""
PMLモジュールにより処理結果 = LLMに入力直前のデータとしてクライアントに納品するjsonを作成するためのスクリプト
"""

import json
from pathlib import Path

from pydantic import BaseModel, Field

from knowledge_transfer.document_processor.steps.text_extractor import (
    PDFMinerTextParser,
)


class ParsedText(BaseModel):
    pages: dict[int, str] = Field(default_factory=dict)

    def to_json_file(self, path: Path | str):
        with open(path, "w", encoding="utf-8") as f:
            json.dump(
                self.model_dump(exclude_defaults=True), f, ensure_ascii=False, indent=2
            )

    @classmethod
    def from_json_file(cls, path: Path | str):
        with open(path, "r", encoding="utf-8") as f:
            return cls.model_validate_json(f.read())


if __name__ == "__main__":
    parser = PDFMinerTextParser()
    document_path = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/【2】ねじ締結.pdf"
    )
    savedir = Path("/home/ec2-user/toyota-knowledge-transfer-algo/data/parsed_text")
    pages = parser.parse(document_path)
    parsed_text = ParsedText(pages=pages)
    parsed_text.to_json_file(savedir / f"{document_path.stem}_pdfminer.json")
    loaded_text = ParsedText.from_json_file(
        savedir / f"{document_path.stem}_pdfminer.json"
    )
