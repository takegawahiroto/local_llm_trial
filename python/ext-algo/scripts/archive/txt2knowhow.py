import argparse
import base64
import os
from mimetypes import guess_type
from string import Template
from typing import Literal

from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from openai import AzureOpenAI
from tool_llms import ToolLLMFactory

argparser = argparse.ArgumentParser()
argparser.add_argument(
    "--input_dir",
    type=str,
    help="Path to the directory containing the text files to convert to knowhow",
)
argparser.add_argument(
    "--output_dir",
    type=str,
    help="Path to the directory to save the output knowhow files",
)
argparser.add_argument(
    "--model", type=str, choices=["gpt-4o", "claude_35_sonnet"], help="使用モデル"
)
args = argparser.parse_args()

load_dotenv()


if args.model == "claude_35_sonnet":
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=60.0,
    )
    llm = ToolLLMFactory.generate(
        client,
        max_retries=3,
        cache_save_dir=os.getenv("CLAUDE_CACHE_DIR"),
        cache_load_dir=os.getenv("CLAUDE_CACHE_DIR"),
    )
    system_prompt = """You are tasked with analyzing a technical document that contains company-specific terminology and complex concepts. Your goal is to extract as much knowledge and know-how as possible from this document, and to prepare a list of questions for the document's creator to clarify any unclear points or to gain additional insights.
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
Remember to be thorough in your analysis and to phrase your questions in a clear, concise manner. Your goal is to maximize the value of the upcoming conversation with the document's creator."""


elif args.model == "gpt-4o":
    client = AzureOpenAI(
        api_key=os.getenv("AZURE_OPENAI_API_KEY"),
        api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
        azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
    )
    llm = ToolLLMFactory.generate(
        client,
        max_retries=3,
        cache_save_dir=os.getenv("GPT_CACHE_DIR"),
        cache_load_dir=os.getenv("GPT_CACHE_DIR"),
    )
    system_prompt = """You are tasked with analyzing a technical document that contains company-specific terminology and complex concepts. Your goal is to extract as much knowledge and know-how as possible from this document, and to prepare a list of questions for the document's creator to clarify any unclear points or to gain additional insights.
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
5. Present your findings in the following format (You must output in Japanese):
extracted_knowledge: [List the key pieces of knowledge and know-how you've extracted from the document, organized by topic or theme]
technical_expressions: [List any technical expressions or difficult concepts you've identified, along with a brief explanation of why they may be challenging to understand]
questions_for_creator: [List your questions for the document's creator, numbered for easy reference]

Remember to be thorough in your analysis and to phrase your questions in a clear, concise manner. Your goal is to maximize the value of the upcoming conversation with the document's creator."""


def read_txt(path: str) -> str:
    with open(path, "r", encoding="utf-8") as file:
        content = file.read()
    return content


def run_simple_claude(
    system: str, messages: list[dict], model=os.getenv("AWS_CLAUDE_MODEL_SONNET")
):
    res = llm.run(system=system, model=model, max_tokens=2048, messages=messages)
    return res


def run_simple_gpt(messages: list[dict], model=os.getenv("AZURE_OPENAI_MODEL_GPT4")):
    response = llm.run(model=model, messages=messages)
    return response


def txt2knowhow(
    input_path: str,
    output_path: str,
    system_prompt: str,
    model: Literal["gpt-4o", "claude_35_sonnet"],
):
    """
    Convert a parsed txt file to a knowhow txt file.
    - input_path: path to the parsed txt (.txt)
    - system_prompt: system prompt
    - output_path: path to the output knowhow file (.txt)
    - model: model to use
    """
    doc_txt = read_txt(input_path)

    # image_data, mime_type = local_image_to_data(input_path)
    if model == "claude_35_sonnet":
        res = run_simple_claude(
            system=system_prompt,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": doc_txt},
                    ],
                }
            ],
        )
        output_text = res.content[0].text
        output_tokens = res.usage.output_tokens
        input_tokens = res.usage.input_tokens

    elif model == "gpt-4o":
        res = run_simple_gpt(
            messages=[
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": doc_txt},
                    ],
                },
            ]
        )
        output_text = res.choices[0].message.content
        output_tokens = res.usage.completion_tokens
        input_tokens = res.usage.prompt_tokens

    with open(output_path, "w") as f:
        f.write(output_text)

    return output_tokens, input_tokens


def main(args):
    output_tokens_sum = 0
    input_tokens_sum = 0
    image_num = 0

    if not os.path.exists(args.output_dir):
        os.makedirs(args.output_dir)

    for image_path in os.listdir(args.input_dir):
        input_path = os.path.join(args.input_dir, image_path)
        output_path = os.path.join(args.output_dir, image_path)
        output_tokens, input_tokens = txt2knowhow(
            input_path=input_path,
            output_path=output_path,
            system_prompt=system_prompt,
            model=args.model,
        )
        output_tokens_sum += output_tokens
        input_tokens_sum += input_tokens
        image_num += 1

    print(args.input_dir.split("/")[-1])
    print(f"output_tokens (avg.): {output_tokens_sum / image_num}")
    print(f"input_tokens (avg.): {input_tokens_sum / image_num}")


if __name__ == "__main__":
    main(args)
