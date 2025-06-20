"""
ノウハウ抽出 2024/09/19 最終報告書ver
質問生成までは行わない
"""

import json
import logging
import os
import shutil
from pathlib import Path
from typing import List, TypedDict

import fitz  # PyMuPDF
import yaml
from anthropic import AnthropicBedrock
from anthropic.types.message import Message
from dotenv import load_dotenv
from tool_llms import ToolLLMFactory
from tqdm import tqdm

from knowledge_transfer.prompts.exp_16 import system_prompt_knowledge_extraction
from knowledge_transfer.utils.claude import (
    ImageContent,
    ImageSource,
    Message,
    TextContent,
    extract_json,
    represent_str,
)

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)
ch = logging.StreamHandler()
ch.setLevel(logging.DEBUG)
formatter = logging.Formatter("%(asctime)s - %(name)s - %(levelname)s - %(message)s")
ch.setFormatter(formatter)
logger.addHandler(ch)

load_dotenv()
yaml.add_representer(str, represent_str)


class InputDocument(TypedDict):
    pages: List[int]
    pdf_path: str
    image_dir: str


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


def main(image_dir: Path, pdf_path: Path, pages: list[int]):
    target_image_paths = [f"{image_dir}/{page_no}.jpg" for page_no in pages]
    pdf_parser = PDFParser()
    parsed_text = pdf_parser.parse(pdf_path)

    # 実験設定
    filename = __file__.split("/")[-1].split(".")[0]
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
        logger=None,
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

        # 画像を実験結果保存先にコピー
        target_image_save_path = experiment_save_path.parent / f"{page_no}.jpg"
        shutil.copy(target_image_path, target_image_save_path)

        # テキストを取得
        context = parsed_text[int(page_no)]
        param = make_param_knowledge_extraction(context, target_image_path)
        params.append(param)
        image_paths.append(str(target_image_save_path))
        save_paths.append(experiment_save_path)

    # 並列実行する
    logger.info(f"Running parallel {len(params)} experiments.")
    responses = llm.run_parallel(params=params, batch_size=5, batch_submit_interval=20)
    for response, param, image_path, save_path in zip(
        responses, params, image_paths, save_paths
    ):
        if response is not None:
            save_result(
                param=param,
                response=response,
                target_image_path=image_path,
                result_save_path=save_path,
            )
        else:
            logger.error(f"Failed to get response for {param}")


if __name__ == "__main__":
    # import argparse

    # parser = argparse.ArgumentParser(
    #     description="Process images and PDF for knowledge extraction."
    # )
    # parser.add_argument(
    #     "--image_dir",
    #     type=Path,
    #     required=True,
    #     help="Directory containing the image files",
    # )
    # parser.add_argument(
    #     "--pdf_path",
    #     type=Path,
    #     required=True,
    #     help="Path to the PDF file",
    # )
    # parser.add_argument(
    #     "--pages",
    #     nargs="+",
    #     type=int,
    #     required=True,
    #     help="List of page numbers to process",
    # )

    # args = parser.parse_args()
    # main(args.image_dir, args.pdf_path, args.pages)

    # 日本語のファイル名に注意。そのままコピペしないと動かない。理想的には英語のファイル名にrenameすることが望まれる。
    input_documents = [
        InputDocument(
            pages=[42, 43, 44, 45],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/【2】ねじ締結.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/【2】ねじ締結",
        ),
        InputDocument(
            pages=[3, 8, 11, 12],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/工作図の読み方_01-20.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/工作図の読み方_01-20",
        ),
        InputDocument(
            pages=[3, 4],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/工作図の読み方_30-50.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/工作図の読み方_30-50",
        ),
        InputDocument(
            pages=[4, 5, 6, 14, 40, 41],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/マシンゲージの取扱い.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/マシンゲージの取扱い",
        ),
        InputDocument(
            pages=[5, 13, 22, 30],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/★②締付教育.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/★②締付教育",
        ),
        InputDocument(
            pages=[10, 11, 14, 16, 38],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/『計測の基礎』.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/『計測の基礎』",
        ),
        InputDocument(
            pages=[10, 11],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/デフ・ハイポイドギヤの基礎_01_26.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/デフ・ハイポイドギヤの基礎_01_26",
        ),
        InputDocument(
            pages=[1],
            pdf_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/加工GEL完成度向上活動_カム穴Bo精度向上.pdf",
            image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/加工GEL完成度向上活動_カム穴Bo精度向上",
        ),
    ]

    for input_document in input_documents:
        logger.info(f"Processing {input_document['pdf_path']}")
        main(
            input_document["image_dir"],
            input_document["pdf_path"],
            input_document["pages"],
        )

"""
python scripts/image2knowhow_20240919.py --image_dir /home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images/【2】ねじ締結 --pdf_path /home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/【2】ねじ締結.pdf --pages 42 43 44 45
"""
