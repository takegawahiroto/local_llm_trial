"""
実験19

曼荼羅のパース実験
まずレイアウトを把握する
2段組かどうかも判定しても良いかも（その場合、レイアウトをまず2段階に分けるなどはあり）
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

from knowledge_transfer.prompts.exp_19 import (
    system_prompt_knowledge_extraction,
    system_prompt_layout_analysis,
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


def make_param_analyze_layout(target_image_path: str):
    """
    レイアウト分析のためのパラメータを生成する関数
    """
    target_source = ImageSource.from_local_file(target_image_path)
    contents = []

    # 画像を入れる
    contents.append(ImageContent(source=target_source))

    messages = [
        Message(
            role="user",
            content=contents,
        ).model_dump()
    ]
    model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    param = {
        "system": system_prompt_layout_analysis,
        "model": model,
        "max_tokens": 4096,
        "messages": messages,
    }
    return param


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

    # 画像の説明と画像を入れる
    contents.append(TextContent(text=context))
    contents.append(ImageContent(source=target_source))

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


if __name__ == "__main__":
    # インプット条件
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/加工GEL完成度向上活動_カム穴Bo精度向上"
    )
    pages = [1]

    # image_dir = Path(
    #     "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/デフ・ハイポイドギヤの基礎_01_26"
    # )
    # pages = list(range(1, 13))

    target_image_paths = [f"{image_dir}/{page_no}.jpg" for page_no in pages]

    # 実験設定
    filename = __file__.split("/")[-1].split(".")[0]
    now = datetime.now(timezone(timedelta(hours=9))).strftime("%Y%m%d_%H%M%S")
    # experiment_id = f"{filename}_{now}"
    experiment_id = filename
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

    # レイアウト分析
    for target_image_path in tqdm(target_image_paths):
        document_name = target_image_path.split("/")[-2]
        page_no = target_image_path.split("/")[-1].split(".")[0]
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        experiment_save_path = experiment_dir / document_name / f"{page_no}_layout.yaml"
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        # テキストを取得
        param = make_param_analyze_layout(target_image_path)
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

        layout_path = experiment_dir / document_name / f"{page_no}_layout.yaml"
        with open(layout_path, "r") as f:
            record = yaml.load(f, Loader=yaml.FullLoader)
            chapters = record["data"]["chapters"]

        for chapter in chapters:
            title = chapter["title"]
            chapter_id = chapter["chapter"]
            description = chapter["description"]
            logger.info(
                f"chapter_id: {chapter_id}, title: {title}, description: {description}"
            )
            context = f"文書の以下の部分に注目して抽出してください。\nchapter: {chapter_id}, title: {title}, description: {description}"
            param = make_param_knowledge_extraction(
                context=context,
                target_image_path=target_image_path,
            )
            params.append(param)
            image_paths.append(target_image_path)

            experiment_save_path = (
                experiment_dir
                / document_name
                / f"{page_no}_{chapter_id}_knowledge.yaml"
            )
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
