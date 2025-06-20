"""
実験17 v2
ノウハウ修正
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

from knowledge_transfer.prompts.exp_17_v2 import (
    system_prompt_knowledge_extraction,
    system_prompt_knowledge_modification,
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


def make_param_knowledge_extraction(context: str, target_image_path: str):
    """
    ナレッジ抽出のためのパラメータを生成する関数

    Args:
        context (str): pymudfのテキスト内容
        target_image_path (str): 対象画像のファイルパス

    Returns:
        dict: ナレッジ抽出のためのパラメータ辞書
    """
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


def make_param_knowledge_modification(context_knowledge: str, target_image_path: str):
    """
    質問生成を行うparam
    """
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
        "param": param,
        "target_image_path": target_image_path,
        "response_message": message,
        "data": data,
        "output_tokens": output_tokens,
        "input_tokens": input_tokens,
    }
    with open(result_save_path, "w") as file:
        yaml.dump(result, file, encoding="utf-8", allow_unicode=True)


def process_knowledge(data: dict) -> dict:
    extracted_knowledge = data.get("抽出された知識", [])
    result = {}
    for topic in extracted_knowledge:
        topic_name = topic.get("トピック", "")
        knowledge_list = [item.get("知識", "") for item in topic.get("内容", [])]
        result[topic_name] = knowledge_list
    return result


if __name__ == "__main__":
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/デフ・ハイポイドギヤの基礎_01_26"
    )
    pdf_path = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/デフ・ハイポイドギヤの基礎_01_26.pdf"
    )
    pages = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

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

    # 配列はまた初期化する
    params = []
    image_paths = []
    save_paths = []

    for target_image_path in tqdm(target_image_paths):
        document_name = target_image_path.split("/")[-2]
        page_no = target_image_path.split("/")[-1].split(".")[0]
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        experiment_save_path = (
            experiment_dir / document_name / f"{page_no}_knowledge_modification.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        knowledge_path = experiment_dir / document_name / f"{page_no}_knowledge.yaml"
        with open(knowledge_path, "r") as f:
            raw_data = yaml.load(f, Loader=yaml.FullLoader)
            knowledge_data = process_knowledge(raw_data["data"])

        context_knowledge = yaml.dump(
            knowledge_data,
            allow_unicode=True,
            default_flow_style=False,
            sort_keys=False,
        )
        param = make_param_knowledge_modification(context_knowledge, target_image_path)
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
