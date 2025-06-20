"""
ドキュメントの知識抽出から仮説生成までの一連のプロセスを管理するクラス

TODO: contextベースで各プロセスを抽象化して、メソッドチェーンで実行できるようにしたい
"""

import json
import logging
import os
from pathlib import Path
from typing import Optional

import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from pydantic import BaseModel, Field
from tool_llms import ToolLLM, ToolLLMFactory
from tqdm import tqdm

from knowledge_transfer.libs.sentence_retriever import SemanticRetriever
from knowledge_transfer.prompts.exp_31 import (
    system_prompt_hypothesis_generation,
    system_prompt_knowledge_extraction,
    system_prompt_knowledge_modification,
    system_prompt_question_creation,
    system_prompt_summarize,
)
from knowledge_transfer.utils.claude import (
    ImageContent,
    ImageSource,
    Message,
    TextContent,
    extract_json,
    represent_str,
)
from knowledge_transfer.utils.pdf import PDFParser

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)
ch = logging.StreamHandler()
ch.setLevel(logging.DEBUG)
formatter = logging.Formatter("%(asctime)s - %(name)s - %(levelname)s - %(message)s")
ch.setFormatter(formatter)
logger.addHandler(ch)

load_dotenv()
yaml.add_representer(str, represent_str)


# RAGで使い回しを良くするために
# class KnowledgeContent(BaseModel):
#     _id: int | None = Field(default=None, alias="ID")
#     topic: str = Field(alias="トピック")
#     content: list[str] = Field(alias="内容")
#     knowledge_level: str = Field(alias="階層")
#     knowledge_type: str = Field(alias="類型")

#     def to_text(self) -> str:
#         return f"{self.topic}\n{self.content}"


class DocumentProcessor:
    def __init__(
        self,
        document_path: Path,
        image_dir: Path,
        experiment_dir: Path,
        experiment_prefix: str,
        pages: list[int],
        llm: Optional[ToolLLM] = None,
        batch_size: int = 5,
        batch_submit_interval: int = 20,
    ):
        """
        Args:
            document_path: PDFドキュメントのパス
            image_dir: ドキュメントの画像が保存されているディレクトリ
            experiment_dir: 実験結果を保存するディレクトリ
            pages: 処理対象のページ番号リスト
            llm: LLMクライアント。Noneの場合は新規作成
        """
        self.document_path = document_path
        self.image_dir = image_dir
        self.pages = pages

        self.target_image_paths = [f"{image_dir}/{page_no}.jpg" for page_no in pages]
        self.llm = llm or self._setup_llm_client()
        self.pdf_parser = PDFParser()

        # 実験ディレクトリの作成
        self.document_name = self.document_path.stem
        self.result_dir = experiment_dir / experiment_prefix / self.document_name
        self.result_dir.mkdir(parents=True, exist_ok=True)

        # llm実行パラメータ
        self.batch_size = batch_size
        self.batch_submit_interval = batch_submit_interval

        # TODO: pdf2imagesプロセスも入れる

    def _setup_llm_client(
        self, timeout: float = 180.0, max_retries: int = 1
    ) -> ToolLLM:
        """LLMクライアントを設定"""
        client = AnthropicBedrock(
            aws_region=os.getenv("AWS_CLAUDE_REGION"),
            timeout=timeout,
        )
        return ToolLLMFactory.generate(
            client,
            max_retries=max_retries,
            cache_save_dir=os.getenv("CLAUDE_CACHE_DIR"),
            cache_load_dir=os.getenv("CLAUDE_CACHE_DIR"),
            logger=logger,
        )

    def process_all(self):
        """全ての処理を実行"""
        # PDFからテキストを抽出
        parsed_text = self.pdf_parser.parse(self.document_path)

        # 各ステップを順番に実行
        logger.info("Step 1: Extracting knowledge from document...")
        self.process_knowledge_extraction(
            parsed_text=parsed_text,
            target_image_paths=self.target_image_paths,
        )

        logger.info("Step 2: Modifying extracted knowledge...")
        self.process_knowledge_modification(
            target_image_paths=self.target_image_paths,
        )

        logger.info("Step 3: Generating summary...")
        self.process_summarize(
            target_image_paths=self.target_image_paths,
        )

        logger.info("Step 4: Creating questions...")
        self.process_question_creation(
            target_image_paths=self.target_image_paths,
        )

        logger.info("Step 5: Generating hypotheses...")
        self.process_hypothesis_generation(
            target_image_paths=self.target_image_paths,
        )

        logger.info("All processing steps completed successfully.")

    def _save_result(
        self,
        param: dict,
        response: Message,
        target_image_path: str | None,
        result_save_path: Path,
        parse_json: bool = True,
    ):
        """LLMの結果を保存"""
        message = response.content[0].text
        output_tokens = response.usage.output_tokens
        input_tokens = response.usage.input_tokens

        try:
            if parse_json:
                data = extract_json(message)
            else:
                data = message
        except (json.JSONDecodeError, ValueError) as e:
            logger.error(e)
            logger.error(f"Failed to extract JSON from message: {message}")
            data = None

        result = {
            "param": param,
            "target_image_path": target_image_path,
            "response_message": message,
            "data": data,
            "output_tokens": output_tokens,
            "input_tokens": input_tokens,
        }
        with open(result_save_path, "w") as file:
            yaml.dump(result, file, encoding="utf-8", allow_unicode=True)

    def _run_and_save_results(
        self,
        params: list[dict],
        image_paths: list[str],
        save_paths: list[Path],
        parse_json: bool = True,
    ):
        """LLMを実行し結果を保存"""
        logger.info(f"Running parallel {len(params)} experiments.")
        responses = self.llm.run_parallel(
            params=params,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
        )
        for response, param, image_path, save_path in zip(
            responses, params, image_paths, save_paths
        ):
            self._save_result(
                param=param,
                response=response,
                target_image_path=image_path,
                result_save_path=save_path,
                parse_json=parse_json,
            )

    def _process_knowledge(self, data: dict) -> dict:
        extracted_knowledge = data.get("抽出された知識", [])
        result = {}
        for topic in extracted_knowledge:
            topic_name = topic.get("トピック", "")
            knowledge_list = [item.get("知識", "") for item in topic.get("内容", [])]
            result[topic_name] = knowledge_list
        return result

    def process_knowledge_extraction(
        self,
        target_image_paths: list[str],
        parsed_text: dict[int, str],
    ) -> None:
        """ナレッジ抽出の処理を行う"""
        params, image_paths, save_paths = [], [], []

        for target_image_path in tqdm(target_image_paths):
            document_name = Path(target_image_path).parent.name
            page_no = Path(target_image_path).stem
            logger.info(f"document_name: {document_name}, page_no: {page_no}")

            context = parsed_text[int(page_no)]
            param = self._make_param_knowledge_extraction(context, target_image_path)
            params.append(param)
            image_paths.append(target_image_path)
            save_paths.append(self.result_dir / f"{page_no}_knowledge.yaml")

        self._run_and_save_results(params, image_paths, save_paths)

    def process_knowledge_modification(
        self,
        target_image_paths: list[str],
    ) -> None:
        """ナレッジ修正の処理を行う"""
        params, image_paths, save_paths = [], [], []

        for target_image_path in tqdm(target_image_paths):
            document_name = Path(target_image_path).parent.name
            page_no = Path(target_image_path).stem
            logger.info(f"document_name: {document_name}, page_no: {page_no}")

            save_path = self.result_dir / f"{page_no}_knowledge_modification.yaml"
            knowledge_path = self.result_dir / f"{page_no}_knowledge.yaml"
            with open(knowledge_path, "r") as f:
                raw_data = yaml.safe_load(f)
                knowledge_data = self._process_knowledge(raw_data["data"])

            context_knowledge = yaml.dump(
                knowledge_data,
                allow_unicode=True,
                default_flow_style=False,
                sort_keys=False,
            )
            param = self._make_param_knowledge_modification(
                context_knowledge, target_image_path
            )
            params.append(param)
            image_paths.append(target_image_path)
            save_paths.append(save_path)

        self._run_and_save_results(params, image_paths, save_paths)

    def _combine_knowledge(
        self,
        target_image_paths: list[str],
        postfix: str = "knowledge.yaml",
    ):
        combined_knowledge = {}

        for target_image_path in target_image_paths:
            logger.info(f"processing {target_image_path}")
            page_no = Path(target_image_path).stem
            filepath = self.result_dir / f"{page_no}_{postfix}"

            with open(filepath, "r") as file:
                data = yaml.safe_load(file)
                topic2knowledge = self._process_knowledge(data["data"])
                combined_knowledge.update(topic2knowledge)

        output_path = self.result_dir / "combined_knowledge.yaml"
        with open(output_path, "w", encoding="utf-8") as file:
            yaml.dump(
                combined_knowledge, file, allow_unicode=True, default_flow_style=False
            )

        return combined_knowledge

    def process_summarize(
        self,
        target_image_paths: list[str],
    ):
        """サマリー生成の処理を行う"""
        combined_knowledge = self._combine_knowledge(target_image_paths)
        context_knowledge = yaml.dump(
            combined_knowledge,
            allow_unicode=True,
            default_flow_style=False,
            sort_keys=False,
        )
        param = self._make_param_summarize(context_knowledge)
        save_path = self.result_dir / "summarized_knowledge.yaml"
        self._run_and_save_results([param], [None], [save_path], parse_json=False)

    def process_question_creation(
        self,
        target_image_paths: list[str],
    ):
        """質問生成の処理を行う"""
        summary_path = self.result_dir / "summarized_knowledge.yaml"
        with open(summary_path, "r") as file:
            context_summary = yaml.safe_load(file)["data"]

        params = []
        save_paths = []

        for target_image_path in target_image_paths:
            document_name = Path(target_image_path).parent.name
            page_no = Path(target_image_path).stem
            logger.info(f"document_name: {document_name}, page_no: {page_no}")

            knowledge_path = self.result_dir / f"{page_no}_knowledge.yaml"
            with open(knowledge_path, "r") as f:
                knowledge_data = self._process_knowledge(yaml.safe_load(f)["data"])

            context_knowledge = yaml.dump(
                knowledge_data,
                allow_unicode=True,
                default_flow_style=False,
                sort_keys=False,
            )

            logger.info(f"Generating questions for {target_image_path}")
            params.append(
                self._make_param_question_creation(
                    context_knowledge, context_summary, target_image_path
                )
            )
            save_paths.append(self.result_dir / f"{page_no}_questions.yaml")

        self._run_and_save_results(params, target_image_paths, save_paths)

    def process_hypothesis_generation(
        self,
        target_image_paths: list[str],
    ):
        """仮説生成の処理を行う"""
        params = []
        save_paths = []

        combined_knowledge_path = self.result_dir / "combined_knowledge.yaml"
        with open(combined_knowledge_path, "r") as f:
            combined_knowledge = yaml.safe_load(f)

        sentences = []
        for topic, topic_sentences in combined_knowledge.items():
            sentence = f"トピック：{topic}\n"
            sentence += "\n".join(f"    {s}" for s in topic_sentences)
            sentences.append(sentence)

        # SemanticRetrieverを用いて関連度の高いtop 5を抜き出す
        retriever = SemanticRetriever(
            sentences=sentences,
            document_dir=str(self.result_dir),
            embedding_name="combined_knowledge_embedding",
            overwrite_embedding=True,
        )

        for target_image_path in target_image_paths:
            document_name = Path(target_image_path).parent.name
            page_no = Path(target_image_path).stem
            logger.info(f"document_name: {document_name}, page_no: {page_no}")

            question_path = self.result_dir / f"{page_no}_questions.yaml"
            with open(question_path, "r") as f:
                questions_data = yaml.safe_load(f)["data"]["作成者への質問"]
                questions = [q["質問内容"] for q in questions_data]
            context_question = "\n".join([f"- {q}" for q in questions])

            top_k = 5
            top_sentences, _ = retriever.search(query=questions, top_k=top_k)
            context_knowledge = "\n".join(top_sentences)
            print("抽出されたコンテキスト")
            print(context_knowledge)

            logger.info(f"Generating hypotheses for {target_image_path}")
            params.append(
                self._make_param_hypothesis_generation(
                    context_question, context_knowledge
                )
            )
            save_paths.append(self.result_dir / f"{page_no}_hypotheses.yaml")

        self._run_and_save_results(params, target_image_paths, save_paths)

    def _make_param_knowledge_extraction(self, context: str, target_image_path: str):
        target_source = ImageSource.from_local_file(target_image_path)
        contents = []

        # 画像を入れる
        contents.append(ImageContent(source=target_source))

        # contextにはpymudfのテキストを入れる
        contents.append(TextContent(text=context))

        messages = [
            Message(
                role="user",
                content=contents,
            ).model_dump()
        ]
        model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
        param = {
            "system": system_prompt_knowledge_extraction,
            "model": model,
            "max_tokens": 4096,
            "messages": messages,
        }
        return param

    def _make_param_knowledge_modification(
        self, context_knowledge: str, target_image_path: str
    ):
        target_source = ImageSource.from_local_file(target_image_path)
        contents = []
        contents.append(TextContent(text=f"資料の画像:"))
        contents.append(ImageContent(source=target_source))

        contents.append(
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
            )
        )

        messages = [
            Message(
                role="user",
                content=contents,
            ).model_dump()
        ]
        model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
        param = {
            "system": system_prompt_knowledge_modification,
            "model": model,
            "max_tokens": 4096,
            "messages": messages,
        }
        return param

    def _make_param_summarize(self, context_knowledge: str):
        contents = []
        contents.append(
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
            )
        )
        messages = [
            Message(
                role="user",
                content=contents,
            ).model_dump()
        ]
        model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
        param = {
            "system": system_prompt_summarize,
            "model": model,
            "max_tokens": 4096,
            "messages": messages,
        }
        return param

    def _make_param_question_creation(
        self, context_knowledge: str, context_summary: str, target_image_path: str
    ):
        target_source = ImageSource.from_local_file(target_image_path)
        contents = []
        contents.append(TextContent(text=f"資料の画像:"))
        contents.append(ImageContent(source=target_source))

        contents.append(
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
            )
        )

        contents.append(TextContent(text=f"資料のサマリー:\n\n{context_summary}"))

        messages = [
            Message(
                role="user",
                content=contents,
            ).model_dump()
        ]
        model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
        param = {
            "system": system_prompt_question_creation,
            "model": model,
            "max_tokens": 4096,
            "messages": messages,
        }
        return param

    def _make_param_hypothesis_generation(
        self, context_question: str, context_knowledge: str
    ):
        contents = []
        contents.append(TextContent(text=f"質問:\n\n{context_question}"))
        contents.append(
            TextContent(
                text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
            )
        )
        messages = [
            Message(
                role="user",
                content=contents,
            ).model_dump()
        ]
        model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
        param = {
            "system": system_prompt_hypothesis_generation,
            "model": model,
            "max_tokens": 4096,
            "messages": messages,
        }
        return param


if __name__ == "__main__":
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/デフ・ハイポイドギヤの基礎_01_26"
    )
    pdf_path = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/デフ・ハイポイドギヤの基礎_01_26.pdf"
    )
    pages = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    processor = DocumentProcessor(
        document_path=pdf_path,
        image_dir=image_dir,
        experiment_dir=Path(
            "/home/ec2-user/toyota-knowledge-transfer-algo/data/experiments"
        ),
        experiment_prefix="exp_31",
        pages=pages,
    )
    processor.process_all()
