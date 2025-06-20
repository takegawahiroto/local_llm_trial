import json
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field


class StepResult(BaseModel):
    """各ページの結果を表すモデル

    各パイプラインステップの処理結果を格納するためのモデル。
    1つのStepResultは通常1ページ分の処理結果を表す。

    Attributes:
        data: ステップの処理結果を格納する辞書。
            例: knowledge_extractionステップでは抽出された知識が格納される
            例: summarizeステップでは要約テキストが格納される
        page_numbers: このStepResultが対応するPDFのページ番号のリスト。
            通常は1ページ分の結果なので1つの要素のみだが、
            summarizeステップなど複数ページをまとめて処理する場合は複数のページ番号を含む
        input_param: ステップの入力パラメータを格納する辞書。
            デバッグやログ目的で使用され、LLMへの入力テキストなどが格納される
    """

    data: dict[str, Any] | None = Field(default_factory=dict)
    page_numbers: list[int] = Field(default_factory=list)
    input_param: dict[str, Any] = Field(default_factory=dict)


class PipelineContext(BaseModel):
    """全てのステップの結果を表すモデル

    パイプライン全体の処理結果と必要な情報を保持するモデル。

    Attributes:
        pdf_path: 処理対象のPDFファイルのパス
        pdf_text_path: PDFから抽出したテキストファイルのパス
        image_dir: PDFから抽出した画像ファイルを保存するディレクトリのパス
        page_numbers: 処理対象のページ番号のリスト。空の場合は全ページが対象
        step_results: 各ステップの処理結果を格納する辞書。
            キー: ステップ名 (例: "1.text_extraction", "2.knowledge_extraction")
            値: そのステップの処理結果(StepResult)のリスト。
                通常、リストの各要素は1ページ分の処理結果を表す。
                ただし、summarizeステップなど複数ページをまとめて処理する場合は、
                リストの長さは1になり、その要素が全ページの処理結果を含む。
    """

    pdf_path: str
    pdf_text_path: str | None = None
    image_dir: str
    page_numbers: list[int] = Field(default_factory=list)
    step_results: dict[str, list[StepResult]] = Field(default_factory=dict)

    def get_image_path(self, page_number: int, extension: str = "jpg") -> Path:
        image_dir = Path(self.image_dir)
        return image_dir / f"{page_number}.{extension}"

    def to_json_file(self, path: Path | str):
        with open(path, "w", encoding="utf-8") as f:
            json.dump(
                self.model_dump(exclude_defaults=True), f, ensure_ascii=False, indent=2
            )

    @classmethod
    def from_json_file(cls, path: Path | str):
        with open(path, "r", encoding="utf-8") as f:
            return cls.model_validate_json(f.read())

    def to_yaml_file(self, path: Path | str):
        with open(path, "w", encoding="utf-8") as f:
            yaml.safe_dump(
                self.model_dump(exclude_defaults=True),
                f,
                allow_unicode=True,
                default_flow_style=False,
            )

    @classmethod
    def from_yaml_file(cls, path: Path | str):
        with open(path, "r", encoding="utf-8") as f:
            data = yaml.safe_load(f)
            return cls.model_validate(data)

    def __str__(self):
        return yaml.dump(self.model_dump(exclude_defaults=True), allow_unicode=True)


class PipelineStep(ABC):
    """各処理ステップの基底クラス

    このクラスはドキュメント処理パイプラインの各ステップを表す抽象基底クラスです。
    各具象クラスは特定の処理（テキスト抽出、知識抽出など）を実装します。

    Attributes:
        step_name (str): ステップを識別する一意の名前。例: "1.text_extraction"

    Methods:
        update_context: 処理結果をコンテキストに保存します
        process: 実際の処理を実行します（サブクラスで実装必須）
        run: processを実行し結果をコンテキストに保存します
    """

    @property
    @abstractmethod
    def step_name(self) -> str:
        """ステップの識別名を返します

        Returns:
            str: ステップの一意の識別名（例: "1.text_extraction"）
        """
        pass

    def update_context(
        self, context: PipelineContext, results: list[StepResult]
    ) -> None:
        """処理結果をコンテキストに保存します

        Args:
            context: パイプラインの実行コンテキスト
            results: 処理結果のリスト。通常1ページにつき1つの結果を含みます
        """
        context.step_results[self.step_name] = results

    @abstractmethod
    def process(self, context: PipelineContext) -> list[StepResult]:
        """実際の処理を実行します

        Args:
            context: パイプラインの実行コンテキスト

        Returns:
            list[StepResult]: 処理結果のリスト。通常1ページにつき1つの結果を含みます
        """
        pass

    def run(self, context: PipelineContext) -> PipelineContext:
        """処理を実行し、結果をコンテキストに保存します

        Args:
            context: パイプラインの実行コンテキスト

        Returns:
            PipelineContext: 更新されたコンテキスト
        """
        results = self.process(context)
        self.update_context(context, results)
        return context
