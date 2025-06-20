"""
ノウハウと質問生成
"""

import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml
from anthropic import AnthropicBedrock
from anthropic.types.message import Message
from dotenv import load_dotenv
from tool_llms import ToolLLMFactory
from tqdm import tqdm

from src.claude_utils import ImageContent, ImageSource, Message, represent_str
from src.prompts.exp_01 import system_prompt

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)
ch = logging.StreamHandler()
ch.setLevel(logging.DEBUG)
formatter = logging.Formatter("%(asctime)s - %(name)s - %(levelname)s - %(message)s")
ch.setFormatter(formatter)
logger.addHandler(ch)

load_dotenv()
yaml.add_representer(str, represent_str)


def make_param(target_image_path: str):
    """
    ナレッジ生成を行うparam
    """
    target_source = ImageSource.from_local_file(target_image_path)
    contents = []
    contents.append(ImageContent(source=target_source))

    messages = [
        Message(
            role="user",
            content=contents,
        ).model_dump()
    ]
    model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    param = {
        "system": system_prompt,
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

    result = {
        "param": param,
        "target_image_path": target_image_path,
        "response_message": message,
        "message": message,
        "output_tokens": output_tokens,
        "input_tokens": input_tokens,
    }
    with open(result_save_path, "w") as file:
        yaml.dump(result, file, encoding="utf-8", allow_unicode=True)


if __name__ == "__main__":
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images/【2】ねじ締結"
    )
    pages = [42, 43, 44, 45, 46, 47, 48, 49, 50, 51]
    target_image_paths = [f"{image_dir}/{page_no}.jpg" for page_no in pages]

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
        param = make_param(target_image_path)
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
