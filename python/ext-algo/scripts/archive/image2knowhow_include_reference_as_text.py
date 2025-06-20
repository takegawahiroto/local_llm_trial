"""
ターゲット画像と、参照画像をテキスト化したものを用いて、
ターゲット画像からノウハウ抽出できるか検証するスクリプト
"""

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from textwrap import dedent

import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from tool_llms import ToolLLM, ToolLLMFactory

from src.claude_utils import ImageContent, ImageSource, Message, TextContent

load_dotenv()


def _represent_str(dumper, instance):
    if "\n" in instance:
        return dumper.represent_scalar("tag:yaml.org,2002:str", instance, style="|")
    else:
        return dumper.represent_scalar("tag:yaml.org,2002:str", instance)


# yaml出力における改行を気持ち整える
yaml.add_representer(str, _represent_str)


def run_simple_claude(
    llm: ToolLLM,
    system: str,
    messages: list[dict],
    model: str = os.getenv("AWS_CLAUDE_MODEL_SONNET"),
    max_tokens: int = 2048,
):
    res = llm.run(system=system, model=model, max_tokens=max_tokens, messages=messages)
    return res


def main(
    system_prompt: str,
    user_prompt: str,
    target_image_paths: list[str] | None = None,
    result_save_path: str | None = None,
):
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=60.0,
    )
    llm = ToolLLMFactory.generate(
        client,
        max_retries=3,
        cache_save_dir=os.getenv("CLAUDE_CACHE_DIR"),
    )

    if target_image_paths is None:
        target_image_paths = []
    target_sources = [ImageSource.from_local_file(path) for path in target_image_paths]

    contents = []
    for i, target_source in enumerate(target_sources):
        contents.append(TextContent(text=f"Target Image {i+1}:"))
        contents.append(ImageContent(source=target_source))

    contents.append(TextContent(text=user_prompt))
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
        "max_tokens": 2048,
        "messages": messages,
    }
    res = llm.run(**param)
    message = res.content[0].text
    output_tokens = res.usage.output_tokens
    input_tokens = res.usage.input_tokens

    result = {
        "system_prompt": system_prompt,
        "user_prompt": user_prompt,
        "target_images": target_image_paths,
        "response_message": message,
        "output_tokens": output_tokens,
        "input_tokens": input_tokens,
    }
    print(result)

    if result_save_path is not None:
        with open(result_save_path, "w") as file:
            yaml.dump(result, file, encoding="utf-8", allow_unicode=True)


if __name__ == "__main__":
    system_prompt = """You are tasked with analyzing a technical document that contains company-specific terminology and complex concepts. 
Your goal is to extract as much knowledge and know-how as possible from this document, and to prepare a list of questions for the document's creator to clarify any unclear points or to gain additional insights.
Please follow these steps to complete the task:
1. Carefully read through the entire document, paying close attention to technical terms, processes, and concepts that are unique to the company or industry.
2. Extract key pieces of knowledge and know-how from the document. This may include:
- Technical processes or procedures
- Best practices or guidelines
- Problem-solving techniques
- Industry-specific insights
- Innovative approaches or methodologies
3. Identify any technical expressions or concepts that are particularly difficult to understand or may require additional explanation.
4. Based on your analysis, generate a list of questions for the document's creator. These questions should aim to:
- Clarify any ambiguous or complex points
- Gain deeper insights into the technical aspects
- Understand the reasoning behind certain processes or decisions
- Explore potential applications or implications of the information
- Avoid asking questions about content that can already be determined from the reference image
5. Present your findings in the following format (You must output in Japanese):
<extracted_knowledge>
[List the key pieces of knowledge and know-how you've extracted from the document, organized by topic or theme]
</extracted_knowledge>
<technical_expressions>
[List any technical expressions or difficult concepts you've identified, along with a brief explanation of why they may be challenging to understand]
</technical_expressions>
<questions_for_creator>
[List your questions for the document's creator, numbered for easy reference]
</questions_for_creator>
Remember to be thorough in your analysis and to phrase your questions in a clear, concise manner. Your goal is to maximize the value of the upcoming conversation with the document's creator.
"""

    # ユーザープロンプト
    user_prompt = """
Analyze the target image and output the extracted knowledge and know-how in the suitable format.
If needed, you can use the following context to understand the target image:

<context>
{context}
</context>
"""

    # コンテキスト
    context = """
- MLFとは、機械式計測器であり、2種類以上の測定ができる総合的なゲージを指します。
"""

    system_prompt = dedent(system_prompt)
    user_prompt = dedent(user_prompt.format(context=context))

    filename = __file__.split("/")[-1].split(".")[0]
    now = datetime.now(timezone(timedelta(hours=9))).strftime("%Y%m%d_%H%M%S")
    experiment_id = f"{filename}_{now}"
    print(f"Experiment ID: {experiment_id}")

    experiment_dir = Path(os.getenv("EXPERIMENT_DIR"))
    if not experiment_dir.exists():
        experiment_dir.mkdir(parents=True)
    experiment_save_path = experiment_dir / f"{experiment_id}.yaml"
    target_image_paths = [
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images/マシンゲージの取扱い/4.jpg"
    ]
    print("target_image_paths: ", target_image_paths)
    main(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        target_image_paths=target_image_paths,
        result_save_path=experiment_save_path,
    )
