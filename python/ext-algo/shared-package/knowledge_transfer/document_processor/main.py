import os
import time
from pathlib import Path
from typing import Literal, Optional

from anthropic import AnthropicBedrock
from openai import AzureOpenAI
from pdf2image import convert_from_path
from tqdm import tqdm

from knowledge_transfer.document_processor.prompts import (
    system_prompt_knowledge_extraction,
    system_prompt_knowledge_extraction_without_parsed_text,
    system_prompt_knowledge_modification,
    system_prompt_question_creation,
    system_prompt_summarize,
)
from knowledge_transfer.document_processor.steps import (
    KnowledgeExtractor,
    KnowledgeModifier,
    PipelineContext,
    PipelineStep,
    QuestionGenerator,
    Summarizer,
    TextExtractor,
)
from knowledge_transfer.utils.llm import LLMServiceAdapter
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)


def _get_llm_service(llm_provider: Literal["claude", "gpt"]) -> LLMServiceAdapter:
    """LLMサービスを取得する関数"""
    try:
        if llm_provider == "claude":
            if not os.getenv("AWS_CLAUDE_REGION"):
                raise ValueError("AWS_CLAUDE_REGIONが設定されていません")
            client = AnthropicBedrock(
                aws_region=os.getenv("AWS_CLAUDE_REGION"),
                timeout=60.0,
            )
        elif llm_provider == "gpt":
            required_env_vars = [
                "AZURE_OPENAI_API_KEY",
                "AZURE_OPENAI_API_VERSION",
                "AZURE_OPENAI_ENDPOINT",
            ]
            missing_vars = [var for var in required_env_vars if not os.getenv(var)]
            if missing_vars:
                raise ValueError(
                    f"必要な環境変数が設定されていません: {', '.join(missing_vars)}"
                )
            client = AzureOpenAI(
                api_key=os.getenv("AZURE_OPENAI_API_KEY"),
                api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
                azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
            )
        else:
            raise ValueError(f"サポートされていないLLMプロバイダーです: {llm_provider}")
        return LLMServiceAdapter(client)
    except Exception as e:
        raise RuntimeError(f"LLMサービスの初期化に失敗しました: {str(e)}")


def get_default_pipeline_steps(
    llm_provider: Literal["claude", "gpt"],
    llm_model: str,
    include_parsed_text: bool = True,
) -> list[PipelineStep]:
    """
    デフォルトのパイプラインステップを取得する関数
    """
    llm_service = _get_llm_service(llm_provider)
    pipeline_steps = []

    # テキスト抽出の結果を使用する場合はTextExtractorを追加
    if include_parsed_text:
        pipeline_steps.append(TextExtractor())
        pipeline_steps.append(
            KnowledgeExtractor(
                llm_service=llm_service,
                system_prompt=system_prompt_knowledge_extraction,
                model=llm_model,
            )
        )
    # テキスト抽出の結果を使用しない場合
    else:
        pipeline_steps.append(
            KnowledgeExtractor(
                llm_service=llm_service,
                system_prompt=system_prompt_knowledge_extraction_without_parsed_text,
                model=llm_model,
            )
        )

    # ノウハウ再精査、要約および質問生成ステップを追加
    pipeline_steps.extend(
        [
            KnowledgeModifier(
                llm_service=llm_service,
                system_prompt=system_prompt_knowledge_modification,
                model=llm_model,
            ),
            Summarizer(
                llm_service=llm_service,
                system_prompt=system_prompt_summarize,
                model=llm_model,
            ),
            QuestionGenerator(
                llm_service=llm_service,
                system_prompt=system_prompt_question_creation,
                model=llm_model,
            ),
        ]
    )

    return pipeline_steps


class DocumentProcessor:
    """PDFドキュメントを処理し、知識抽出・要約・質問生成などの一連の処理を実行するクラス

    このクラスは以下の主要な機能を提供します:
    - PDFファイルの画像への変換
    - テキスト抽出結果の読み込み
    - LLMを使用した知識抽出・修正
    - 文書要約の生成
    - 質問の生成

    Attributes:
        document_path (Optional[str]): 処理対象のPDFファイルのパス
        page_numbers (Optional[list[int]]): 処理対象のページ番号のリスト。Noneの場合は全ページを処理
        image_dir (Optional[str]): PDFから変換した画像の保存先ディレクトリ
        parsed_text_path (Optional[str]): 事前に抽出済みのテキストファイルのパス
        context (PipelineContext): パイプライン処理で共有される文脈情報
        pipeline_steps (list[PipelineStep]): 実行する処理ステップのリスト
        dpi (int): PDF→画像変換時の解像度(デフォルト: 300)

    Note:
        - document_pathとparsed_text_pathの少なくとも一方は必須
        - pipeline_stepsを指定しない場合は、llm_providerとllm_modelに基づいてデフォルトのステップが設定される
    """

    def __init__(
        self,
        document_path: Optional[str],
        page_numbers: Optional[list[int]],
        image_dir: Optional[str],
        parsed_text_path: Optional[str],
        llm_provider: Literal["claude", "gpt"],
        llm_model: str,
        context: Optional[PipelineContext] = None,
        pipeline_steps: Optional[list[PipelineStep]] = None,
        dpi: int = 300,
    ):
        """DocumentProcessorの初期化

        Args:
            document_path: 処理対象のPDFファイルのパス
            page_numbers: 処理対象のページ番号のリスト。Noneの場合は全ページを処理
            image_dir: PDFから変換した画像の保存先ディレクトリ
            parsed_text_path: 事前に抽出済みのテキストファイルのパス
            llm_provider: 使用するLLMプロバイダ ("claude" or "gpt")
            llm_model: 使用するLLMモデル名
            context: 既存のパイプライン文脈。Noneの場合は新規作成
            pipeline_steps: カスタムのパイプラインステップ。Noneの場合はデフォルト設定
            dpi: PDF→画像変換時の解像度

        Raises:
            ValueError: document_pathとparsed_text_pathの両方がNoneの場合
        """
        if document_path:
            pdf_path = Path(document_path)
            if not pdf_path.exists():
                raise FileNotFoundError(f"PDFファイルが見つかりません: {document_path}")
            if not pdf_path.is_file():
                raise ValueError(
                    f"指定されたパスはファイルではありません: {document_path}"
                )
            if not os.access(pdf_path, os.R_OK):
                raise PermissionError(
                    f"PDFファイルの読み取り権限がありません: {document_path}"
                )

        self.document_path = document_path
        self.image_dir = image_dir
        self.page_numbers = page_numbers
        self.parsed_text_path = parsed_text_path
        self.include_parsed_text = self.parsed_text_path is not None
        self.context = context or self.initialize_context()
        self.pipeline_steps = pipeline_steps or get_default_pipeline_steps(
            llm_provider, llm_model, self.include_parsed_text
        )
        self.dpi = dpi

    def initialize_context(self) -> PipelineContext:
        context = PipelineContext(
            pdf_path=self.document_path,
            image_dir=self.image_dir,
            page_numbers=self.page_numbers,
            pdf_text_path=self.parsed_text_path,
        )
        logger.info(f"Contextを次の通り初期化しました: {context}")
        return context

    def convert_pdf_to_images(self):
        pdf_path = Path(self.document_path)
        image_dir = Path(self.image_dir)
        try:
            image_dir.mkdir(parents=True, exist_ok=True)
        except PermissionError:
            raise PermissionError(
                f"保存先ディレクトリの作成権限がありません: {image_dir}"
            )

        # page_numbersが指定されている場合はその範囲のみ変換
        if self.page_numbers:
            pages = self.page_numbers
        else:
            # 指定がない場合は全ページ変換
            images = convert_from_path(str(pdf_path), dpi=self.dpi)
            pages = range(1, len(images) + 1)

        images = convert_from_path(str(pdf_path), dpi=self.dpi)
        for i in tqdm(pages, desc="PDFを画像に変換中"):
            image = images[
                i - 1
            ]  # PDFのページ番号は1始まりだが、convert_from_pathのインデックスは0始まり
            image_path = image_dir / f"{i}.jpg"
            image.save(str(image_path), "JPEG", quality=self.dpi)

    def run_all(self, save_path: Optional[Path | str] = None):
        logger.info("PDFから画像をエクスポートします。")
        self.convert_pdf_to_images()
        logger.info(f"PDFから画像をエクスポートし、{self.image_dir}に保存しました。")

        for step in self.pipeline_steps:
            logger.info(f"{step.step_name}を実行します。")
            start_time = time.time()
            self.context = step.run(self.context)
            end_time = time.time()
            elapsed_time = end_time - start_time
            logger.info(f"{step.step_name}の処理時間: {elapsed_time:.2f}秒")
            if save_path:
                self.save_context(save_path)

    def save_context(self, save_path: Path | str):
        try:
            save_path = Path(save_path)
            try:
                save_path.parent.mkdir(parents=True, exist_ok=True)
            except PermissionError:
                raise PermissionError(
                    f"保存先ディレクトリの作成権限がありません: {save_path.parent}"
                )

            if save_path.suffix.lower() in [".yaml", ".yml"]:
                self.context.to_yaml_file(save_path)
            elif save_path.suffix.lower() == ".json":
                self.context.to_json_file(save_path)
            else:
                raise ValueError(
                    f"サポートされていないファイル形式です: {save_path.suffix}"
                )
        except Exception as e:
            raise RuntimeError(f"コンテキストの保存に失敗しました: {str(e)}")
