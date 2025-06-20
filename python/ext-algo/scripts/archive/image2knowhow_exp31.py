"""
質問をよりクローズドに生成したい
"""

import json
import logging
import os
from pathlib import Path
from typing import Any

import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from tool_llms import ToolLLM, ToolLLMFactory
from tqdm import tqdm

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


def setup_experiment(experiment_dir: Path) -> Path:
    filename = Path(__file__).stem
    experiment_id = filename
    logger.info(f"Experiment ID: {experiment_id}")
    experiment_dir = experiment_dir / experiment_id
    experiment_dir.mkdir(parents=True, exist_ok=True)
    return experiment_dir


def setup_llm_client(timeout: float = 180.0, max_retries: int = 1) -> ToolLLM:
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


def save_result(
    param: dict,
    response: Message,
    target_image_path: str | None,
    result_save_path: str,
    parse_json: bool = True,
):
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


def run_and_save_results(
    llm: ToolLLM,
    params: list[dict[str, Any]],
    image_paths: list[str],
    save_paths: list[Path],
    parse_json: bool = True,
) -> None:
    """LLMを実行し、結果を保存する"""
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
            parse_json=parse_json,
        )


def make_param_knowledge_extraction(context: str, target_image_path: str):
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


def make_param_summarize(context_knowledge: str):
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


def make_param_question_creation(
    context_knowledge: str, context_summary: str, target_image_path: str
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


def make_param_hypothesis_generation(context_question: str, context_knowledge: str):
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


def process_knowledge(data: dict) -> dict:
    extracted_knowledge = data.get("抽出された知識", [])
    result = {}
    for topic in extracted_knowledge:
        topic_name = topic.get("トピック", "")
        knowledge_list = [item.get("知識", "") for item in topic.get("内容", [])]
        result[topic_name] = knowledge_list
    return result


def process_knowledge_extraction(
    llm: ToolLLM,
    target_image_paths: list[str],
    parsed_text: dict[int, str],
    experiment_dir: Path,
) -> None:
    """ナレッジ抽出の処理を行う"""
    params, image_paths, save_paths = [], [], []

    for target_image_path in tqdm(target_image_paths):
        document_name = Path(target_image_path).parent.name
        page_no = Path(target_image_path).stem
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        experiment_save_path = (
            experiment_dir / document_name / f"{page_no}_knowledge.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        context = parsed_text[int(page_no)]
        param = make_param_knowledge_extraction(context, target_image_path)
        params.append(param)
        image_paths.append(target_image_path)
        save_paths.append(experiment_save_path)

    run_and_save_results(llm, params, image_paths, save_paths)


def process_knowledge_modification(
    llm: ToolLLM, target_image_paths: list[str], experiment_dir: Path
) -> None:
    """ナレッジ修正の処理を行う"""
    params, image_paths, save_paths = [], [], []

    for target_image_path in tqdm(target_image_paths):
        document_name = Path(target_image_path).parent.name
        page_no = Path(target_image_path).stem
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        experiment_save_path = (
            experiment_dir / document_name / f"{page_no}_knowledge_modification.yaml"
        )
        experiment_save_path.parent.mkdir(parents=True, exist_ok=True)

        knowledge_path = experiment_dir / document_name / f"{page_no}_knowledge.yaml"
        with open(knowledge_path, "r") as f:
            raw_data = yaml.safe_load(f)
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

    run_and_save_results(llm, params, image_paths, save_paths)


def combine_knowledge(
    target_image_paths: list[str],
    experiment_dir: Path,
    postfix: str = "knowledge.yaml",
):
    combined_knowledge = {}

    for target_image_path in target_image_paths:
        logger.info(f"processing {target_image_path}")
        document_name = Path(target_image_path).parent.name
        page_no = Path(target_image_path).stem
        filepath = experiment_dir / document_name / f"{page_no}_{postfix}"

        with open(filepath, "r") as file:
            data = yaml.safe_load(file)
            topic2knowledge = process_knowledge(data["data"])
            combined_knowledge.update(topic2knowledge)

    output_path = experiment_dir / document_name / "combined_knowledge.yaml"
    with open(output_path, "w", encoding="utf-8") as file:
        yaml.dump(
            combined_knowledge, file, allow_unicode=True, default_flow_style=False
        )

    return combined_knowledge


def process_summarize(
    llm: ToolLLM, target_image_paths: list[str], experiment_dir: Path
):
    combined_knowledge = combine_knowledge(target_image_paths, experiment_dir)
    context_knowledge = yaml.dump(
        combined_knowledge,
        allow_unicode=True,
        default_flow_style=False,
        sort_keys=False,
    )
    param = make_param_summarize(context_knowledge)
    document_name = Path(target_image_paths[0]).parent.name
    save_path = experiment_dir / document_name / "summarized_knowledge.yaml"
    run_and_save_results(llm, [param], [None], [save_path], parse_json=False)


def process_question_creation(
    llm: ToolLLM, target_image_paths: list[str], experiment_dir: Path
):
    document_name = Path(target_image_paths[0]).parent.name
    summary_path = experiment_dir / document_name / "summarized_knowledge.yaml"
    with open(summary_path, "r") as file:
        context_summary = yaml.safe_load(file)["data"]

    params = []
    save_paths = []

    for target_image_path in target_image_paths:
        document_name = Path(target_image_path).parent.name
        page_no = Path(target_image_path).stem
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        knowledge_path = experiment_dir / document_name / f"{page_no}_knowledge.yaml"
        with open(knowledge_path, "r") as f:
            knowledge_data = process_knowledge(yaml.safe_load(f)["data"])

        context_knowledge = yaml.dump(
            knowledge_data,
            allow_unicode=True,
            default_flow_style=False,
            sort_keys=False,
        )

        logger.info(f"Generating questions for {target_image_path}")
        params.append(
            make_param_question_creation(
                context_knowledge, context_summary, target_image_path
            )
        )
        save_paths.append(experiment_dir / document_name / f"{page_no}_questions.yaml")

    run_and_save_results(llm, params, target_image_paths, save_paths)


def process_hypothesis_generation(
    llm: ToolLLM, target_image_paths: list[str], experiment_dir: Path
):
    """仮説生成の処理を行う"""
    params = []
    save_paths = []

    # combined_knowledgeの読み込み
    document_name = Path(target_image_paths[0]).parent.name
    combined_knowledge_path = experiment_dir / document_name / "combined_knowledge.yaml"
    with open(combined_knowledge_path, "r") as f:
        combined_knowledge = yaml.safe_load(f)

    context_knowledge = yaml.dump(
        combined_knowledge,
        allow_unicode=True,
        default_flow_style=False,
        sort_keys=False,
    )

    for target_image_path in target_image_paths:
        document_name = Path(target_image_path).parent.name
        page_no = Path(target_image_path).stem
        logger.info(f"document_name: {document_name}, page_no: {page_no}")

        # 質問データの読み込み
        question_path = experiment_dir / document_name / f"{page_no}_questions.yaml"
        with open(question_path, "r") as f:
            questions_data = yaml.safe_load(f)["data"]["作成者への質問"]
            questions = [q["質問内容"] for q in questions_data]
        context_question = "\n".join([f"- {q}" for q in questions])

        logger.info(f"Generating hypotheses for {target_image_path}")
        params.append(
            make_param_hypothesis_generation(context_question, context_knowledge)
        )
        save_paths.append(experiment_dir / document_name / f"{page_no}_hypotheses.yaml")

    run_and_save_results(llm, params, target_image_paths, save_paths)


def main(image_dir: Path, pdf_path: Path, pages: list[int]):
    experiment_dir = setup_experiment(experiment_dir=Path(os.getenv("EXPERIMENT_DIR")))
    llm = setup_llm_client()

    target_image_paths = [f"{image_dir}/{page_no}.jpg" for page_no in pages]

    # pdf_parser = PDFParser()
    # parsed_text = pdf_parser.parse(pdf_path)

    # process_knowledge_extraction(llm, target_image_paths, parsed_text, experiment_dir)
    # process_knowledge_modification(llm, target_image_paths, experiment_dir)
    # combine_knowledge(target_image_paths, experiment_dir)
    # process_summarize(llm, target_image_paths, experiment_dir)
    # process_question_creation(llm, target_image_paths, experiment_dir)
    process_hypothesis_generation(llm, target_image_paths, experiment_dir)


if __name__ == "__main__":
    image_dir = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/デフ・ハイポイドギヤの基礎_01_26"
    )
    pdf_path = Path(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/デフ・ハイポイドギヤの基礎_01_26.pdf"
    )
    pages = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    # pages = [2, 3]
    main(image_dir, pdf_path, pages)
