"""
実験17
質問生成時にノウハウも加える。質問がどのノウハウに対する質問なのか、紐付けを用意しておく。

2024/10/01 デモ用に下記のドキュメントを対象とする
https://www.nise.go.jp/cms/resources/content/10825/seika6_4.pdf
"""

import json
import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from tool_llms import ToolLLMFactory
from tqdm import tqdm

from knowledge_transfer.prompts.exp_17 import (
    system_prompt_knowledge_extraction,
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


def make_param_knowledge_extraction(contexts: list[str], target_image_paths: list[str]):
    """
    ナレッジ抽出のためのパラメータを生成する関数

    Args:
        context (str): pymudfのテキスト内容
        target_image_path (str): 対象画像のファイルパス

    Returns:
        dict: ナレッジ抽出のためのパラメータ辞書
    """
    target_sources = [ImageSource.from_local_file(path) for path in target_image_paths]
    contents = []

    # 画像を入れる
    for target_source, context in zip(target_sources, contexts):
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


def make_param_question_creation(
    context_summary: str, context_knowledge: str, target_image_paths: list[str]
):
    """
    質問生成を行うparam
    """
    target_sources = [ImageSource.from_local_file(path) for path in target_image_paths]
    contents = []
    contents.append(
        TextContent(
            text=f"資料全体のサマリー、目的およびコアメッセージ:\n\n{context_summary}"
        )
    )
    contents.append(
        TextContent(
            text=f"資料から抽出されたテキスト形式のノウハウリスト:\n\n{context_knowledge}"
        )
    )
    contents.append(TextContent(text=f"質問生成の対象となる資料の画像:"))
    for target_source in target_sources:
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


def save_result(
    param: dict,
    response: Message,
    target_image_paths: list[str] | None,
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
        "param": param,
        "target_image_paths": target_image_paths,
        "response_message": message,
        "data": data,
        "output_tokens": output_tokens,
        "input_tokens": input_tokens,
    }
    with open(result_save_path, "w") as file:
        yaml.dump(result, file, encoding="utf-8", allow_unicode=True)


if __name__ == "__main__":
    # インプット条件
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/デモドキュメント/images/３Dプリンターを使ってみよう"
    )
    pdf_path = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/デモドキュメント/３Dプリンターを使ってみよう.pdf"
    )
    pages_list = [
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 6],
        [6, 7],
        [7, 8],
        [8, 9],
    ]
    target_image_paths_list = [
        [f"{image_dir}/{page_no}.jpg" for page_no in pages] for pages in pages_list
    ]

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
    image_paths_list = []
    save_paths = []

    # ナレッジ抽出
    for target_image_paths in tqdm(target_image_paths_list):
        document_name = target_image_paths[0].split("/")[-2]
        page_nos = [
            page_no.split("/")[-1].split(".")[0] for page_no in target_image_paths
        ]
        logger.info(f"document_name: {document_name}, page_nos: {page_nos}")

        experiment_save_path = (
            experiment_dir / document_name / f"{'_'.join(page_nos)}_knowledge.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        # テキストを取得
        contexts = [parsed_text[int(page_no)] for page_no in page_nos]
        param = make_param_knowledge_extraction(contexts, target_image_paths)
        params.append(param)
        image_paths_list.append(target_image_paths)
        save_paths.append(experiment_save_path)

    # 並列実行する
    logger.info(f"Running parallel {len(params)} experiments.")
    responses = llm.run_parallel(params=params, batch_size=5, batch_submit_interval=20)
    for response, param, image_paths, save_path in zip(
        responses, params, image_paths_list, save_paths
    ):
        save_result(
            param=param,
            response=response,
            target_image_paths=image_paths,
            result_save_path=save_path,
        )

    # サマリー生成
    filepaths = list((experiment_dir / document_name).glob("*_knowledge.yaml"))
    param = make_param_summarize(filepaths)
    response = llm.run(**param)
    summary_save_path = experiment_dir / document_name / f"summary.yaml"
    save_result(
        param=param,
        response=response,
        target_image_paths=None,
        result_save_path=summary_save_path,
    )

    # 質問生成
    with open(summary_save_path, "r") as f:
        summary = yaml.load(f, Loader=yaml.FullLoader)["data"]

    context_summary = yaml.dump(
        summary,
        allow_unicode=True,
        default_flow_style=False,
        sort_keys=False,
    )

    # 配列はまた初期化する
    params = []
    image_paths_list = []
    save_paths = []

    for target_image_paths in tqdm(target_image_paths_list):
        document_name = target_image_paths[0].split("/")[-2]
        page_nos = [
            page_no.split("/")[-1].split(".")[0] for page_no in target_image_paths
        ]
        logger.info(f"document_name: {document_name}, page_nos: {page_nos}")

        experiment_save_path = (
            experiment_dir / document_name / f"{'_'.join(page_nos)}_question.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        knowledge_path = (
            experiment_dir / document_name / f"{'_'.join(page_nos)}_knowledge.yaml"
        )
        with open(knowledge_path, "r") as f:
            record = yaml.load(f, Loader=yaml.FullLoader)
            context_knowledge = yaml.dump(
                record["data"]["抽出された知識"],
                allow_unicode=True,
                default_flow_style=False,
                sort_keys=False,
            )

        param = make_param_question_creation(
            context_summary, context_knowledge, target_image_paths
        )
        params.append(param)
        image_paths_list.append(target_image_paths)
        save_paths.append(experiment_save_path)

    logger.info(f"Running parallel {len(params)} experiments.")
    responses = llm.run_parallel(params=params, batch_size=5, batch_submit_interval=20)
    for response, param, image_paths, save_path in zip(
        responses, params, image_paths_list, save_paths
    ):
        save_result(
            param=param,
            response=response,
            target_image_paths=image_paths,
            result_save_path=save_path,
        )
