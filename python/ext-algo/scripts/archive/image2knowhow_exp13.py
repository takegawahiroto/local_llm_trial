"""
ノウハウと質問生成

1. 各ページからノウハウを生成する
2. 各ページのノウハウリストから、資料全体のサマリーを生成する
3. 資料全体のサマリーを踏まえて、質問生成を行う

PDFから直接抽出したテキスト情報を加えることで改善させる
"""

import json
import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import fitz  # PyMuPDF
import yaml
from anthropic import AnthropicBedrock
from anthropic.types.message import Message
from dotenv import load_dotenv
from src.claude_utils import (
    ImageContent,
    ImageSource,
    Message,
    TextContent,
    extract_json,
    represent_str,
)
from src.prompts.exp_13 import (
    system_prompt_knowledge_extraction,
    system_prompt_question_creation,
    system_prompt_refine_questions,
    system_prompt_summarize,
)
from tool_llms import ToolLLMFactory
from tqdm import tqdm

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)
ch = logging.StreamHandler()
ch.setLevel(logging.DEBUG)
formatter = logging.Formatter("%(asctime)s - %(name)s - %(levelname)s - %(message)s")
ch.setFormatter(formatter)
logger.addHandler(ch)

load_dotenv()
yaml.add_representer(str, represent_str)


class PDFParser:
    def parse(self, filepath: str) -> dict[int, str]:
        try:
            document = fitz.open(filepath)

        except Exception as e:
            raise e
        self.doc_pages = len(document)

        # pageごとにテキストが入っていると予想
        parsed_text = dict()

        for page_no, page in enumerate(document):
            parsed_text[page_no + 1] = page.get_text()

        # 文字数をカウント
        self.text_len = [len(text) for text in parsed_text.values()]
        return parsed_text


def make_param_knowledge_extraction(context: str, target_image_path: str):
    """
    ナレッジ生成を行うparam
    """
    target_source = ImageSource.from_local_file(target_image_path)
    contents = []
    contents.append(ImageContent(source=target_source))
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


def make_param_summarize(filepaths: list[str | Path]):
    """
    サマリー生成を行うparam
    """
    records_str = ""
    for i, filepath in enumerate(filepaths):
        with open(filepath, "r") as f:
            record = yaml.load(f, Loader=yaml.FullLoader)
            record_knowledge = yaml.dump(
                record["data"]["抽出された知識"],
                allow_unicode=True,
                default_flow_style=False,
                sort_keys=False,
            )
            records_str += f"# page {i + 1}\n {record_knowledge}\n\n"

    print("抽出された知識の一覧:\n")
    print(records_str)

    contents = []
    contents.append(TextContent(text=records_str))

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


def make_param_question_creation(context: str, target_image_path: str):
    """
    質問生成を行うparam
    """
    target_source = ImageSource.from_local_file(target_image_path)
    contents = []
    contents.append(TextContent(text=f"資料全体のサマリー:\n\n{context}"))
    contents.append(TextContent(text=f"質問生成の対象となるページ:"))
    contents.append(ImageContent(source=target_source))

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


def make_param_question_refinement(query: str, context: str, target_image_path: str):
    """
    質問の洗練を行うparam
    """
    target_source = ImageSource.from_local_file(target_image_path)
    contents = []
    contents.append(TextContent(text=f"質問生成の対象となるページ:"))
    contents.append(ImageContent(source=target_source))
    contents.append(
        TextContent(text=f"ページから抽出されたノウハウリスト:\n\n{context}")
    )
    contents.append(TextContent(text=f"ブラッシュアップすべき質問:"))
    contents.append(TextContent(text=query))
    messages = [
        Message(
            role="user",
            content=contents,
        ).model_dump()
    ]
    model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    param = {
        "system": system_prompt_refine_questions,
        "model": model,
        "max_tokens": 4096,
        "messages": messages,
    }
    return param


def save_result(
    param: dict,
    response: Message,
    target_image_path: str | None,
    result_save_path: str,
):
    message = response.content[0].text
    output_tokens = response.usage.output_tokens
    input_tokens = response.usage.input_tokens

    try:
        data = extract_json(message)
    except (json.JSONDecodeError, ValueError) as e:
        logger.error(e)
        logger.error(f"Failed to extract JSON from message: {message}")
        data = None

    result = {
        # "system_prompt": param["system"],
        "param": param,
        "target_image_path": target_image_path,
        "response_message": message,
        "data": data,
        "output_tokens": output_tokens,
        "input_tokens": input_tokens,
    }
    with open(result_save_path, "w") as file:
        yaml.dump(result, file, encoding="utf-8", allow_unicode=True)


if __name__ == "__main__":
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images/【2】ねじ締結"
    )
    pdf_path = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/【2】ねじ締結.pdf"
    )
    pages = [42, 43, 44, 45]
    target_image_paths = [f"{image_dir}/{page_no}.jpg" for page_no in pages]

    pdf_parser = PDFParser()
    parsed_text = pdf_parser.parse(pdf_path)

    # 実験設定
    filename = __file__.split("/")[-1].split(".")[0]
    now = datetime.now(timezone(timedelta(hours=9))).strftime("%Y%m%d_%H%M%S")
    experiment_id = f"{filename}_{now}"
    logger.info(f"Experiment ID: {experiment_id}")

    # 実験保存先
    experiment_dir = Path(os.getenv("EXPERIMENT_DIR")) / experiment_id

    # クライアントの設定
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=60.0,
    )
    llm = ToolLLMFactory.generate(
        client,
        max_retries=3,
        cache_save_dir=os.getenv("CLAUDE_CACHE_DIR"),
        cache_load_dir=os.getenv("CLAUDE_CACHE_DIR"),
        logger=logger,
    )

    params = []
    image_paths = []
    save_paths = []

    # ナレッジ抽出
    for target_image_path in tqdm(target_image_paths):
        document_name = target_image_path.split("/")[-2]
        page_no = target_image_path.split("/")[-1].split(".")[0]
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        experiment_save_path = (
            experiment_dir / document_name / f"{page_no}_knowledge.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        # テキストを取得
        context = parsed_text[int(page_no)]
        print(context)
        param = make_param_knowledge_extraction(context, target_image_path)
        params.append(param)
        image_paths.append(target_image_path)
        save_paths.append(experiment_save_path)

    # 並列実行する
    logger.info(f"Running parallel {len(params)} experiments.")
    responses = llm.run_parallel(params=params, batch_size=5, batch_submit_interval=20)
    for response, param, image_path, save_path in zip(
        responses, params, image_paths, save_paths
    ):
        save_result(
            param=param,
            response=response,
            target_image_path=image_path,
            result_save_path=save_path,
        )

    # サマリー生成
    filepaths = list((experiment_dir / document_name).glob("*_knowledge.yaml"))
    param = make_param_summarize(filepaths)
    response = llm.run(**param)
    summary_save_path = experiment_dir / document_name / f"{page_no}_summary.yaml"
    save_result(
        param=param,
        response=response,
        target_image_path=None,
        result_save_path=summary_save_path,
    )

    # 質問生成
    with open(summary_save_path, "r") as f:
        summary = yaml.load(f, Loader=yaml.FullLoader)["data"]

    context = yaml.dump(
        summary,
        allow_unicode=True,
        default_flow_style=False,
        sort_keys=False,
    )
    print(context)

    # 配列はまた初期化する
    params = []
    image_paths = []
    save_paths = []

    for target_image_path in tqdm(target_image_paths):
        document_name = target_image_path.split("/")[-2]
        page_no = target_image_path.split("/")[-1].split(".")[0]
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        experiment_save_path = (
            experiment_dir / document_name / f"{page_no}_question.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)
        param = make_param_question_creation(context, target_image_path)
        params.append(param)
        image_paths.append(target_image_path)
        save_paths.append(experiment_save_path)

    logger.info(f"Running parallel {len(params)} experiments.")
    responses = llm.run_parallel(params=params, batch_size=5, batch_submit_interval=20)
    for response, param, image_path, save_path in zip(
        responses, params, image_paths, save_paths
    ):
        save_result(
            param=param,
            response=response,
            target_image_path=image_path,
            result_save_path=save_path,
        )

    # 質問の洗練
    params = []
    image_paths = []
    save_paths = []

    for target_image_path in tqdm(target_image_paths):
        document_name = target_image_path.split("/")[-2]
        page_no = target_image_path.split("/")[-1].split(".")[0]
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        knowledge_save_path = (
            experiment_dir / document_name / f"{page_no}_knowledge.yaml"
        )
        question_save_path = experiment_dir / document_name / f"{page_no}_question.yaml"

        with open(knowledge_save_path, "r") as f:
            record = yaml.load(f, Loader=yaml.FullLoader)
            context = yaml.dump(
                record["data"]["抽出された知識"],
                allow_unicode=True,
                default_flow_style=False,
                sort_keys=False,
            )

        with open(question_save_path, "r") as f:
            record = yaml.load(f, Loader=yaml.FullLoader)
            questions = record["data"]["作成者への質問"]
            questions = [question["質問内容"] for question in questions]
            for i, question in enumerate(questions):
                logger.info(f"question: {question}")
                logger.info(f"context: {context}")
                logger.info(f"target_image_path: {target_image_path}")

                param = make_param_question_refinement(
                    question, context, target_image_path
                )
                experiment_save_path = (
                    experiment_dir
                    / document_name
                    / f"{page_no}_{i}_question_refinement.yaml"
                )
                params.append(param)
                image_paths.append(target_image_path)
                save_paths.append(experiment_save_path)

    logger.info(f"Running parallel {len(params)} experiments.")
    responses = llm.run_parallel(params=params, batch_size=5, batch_submit_interval=20)
    for response, param, image_path, save_path in zip(
        responses, params, image_paths, save_paths
    ):
        save_result(
            param=param,
            response=response,
            target_image_path=image_path,
            result_save_path=save_path,
        )
