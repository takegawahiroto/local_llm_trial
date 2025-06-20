import os
from typing import Literal

from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from openai import AzureOpenAI

from knowledge_transfer.services.llm_v2 import (
    ImageContent,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
    TextContent,
)

load_dotenv()


def get_service(model: Literal["gpt-4o", "claude_35_sonnet"]) -> LLMServiceAdapter:
    if model == "claude_35_sonnet":
        client = AnthropicBedrock(
            aws_region=os.getenv("AWS_CLAUDE_REGION"),
            timeout=60.0,
        )
    else:  # gpt-4o
        client = AzureOpenAI(
            api_key=os.getenv("AZURE_OPENAI_API_KEY"),
            api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
            azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
        )
    return LLMServiceAdapter(client)


def run_text_example():
    # Simple text request example
    text_param = LLMRequestParam(
        model="",  # Will be overridden
        system="You are a helpful assistant.",
        messages=[LLMMessage(role="user", content="Hello, how are you?")],
    )

    # Test with GPT-4
    gpt_service = get_service("gpt-4o")
    text_param.model = os.getenv("AZURE_OPENAI_MODEL_GPT4O")
    gpt_response = gpt_service.request(text_param)
    print("GPT-4 text response:", gpt_response)

    # Test with Claude
    claude_service = get_service("claude_35_sonnet")
    text_param.model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    claude_response = claude_service.request(text_param)
    print("Claude text response:", claude_response)


def run_image_example(image_path: str):
    # Image analysis example
    image_param = LLMRequestParam(
        model="",  # Will be overridden
        system="""You are a veteran engineer at an automobile company.
Your mission is to accurately convert the text, tables, and diagrams in the image into text.""",
        messages=[
            LLMMessage(
                role="user",
                content=[
                    TextContent(text="Please analyze this image."),
                    ImageContent(image_path=image_path),
                ],
            )
        ],
    )

    # Test with GPT-4
    gpt_service = get_service("gpt-4o")
    image_param.model = os.getenv("AZURE_OPENAI_MODEL_GPT4O")
    gpt_response = gpt_service.request(image_param)
    print("GPT-4 image analysis response:", gpt_response)

    # Test with Claude
    claude_service = get_service("claude_35_sonnet")
    image_param.model = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    claude_response = claude_service.request(image_param)
    print("Claude image analysis response:", claude_response)


def run_parallel_example():
    # Parallel request example
    base_messages = [
        LLMMessage(role="user", content=f"What is {i}+{i}?") for i in range(5)
    ]

    # Test with GPT-4
    gpt_service = get_service("gpt-4o")
    gpt_params = [
        LLMRequestParam(
            model=os.getenv("AZURE_OPENAI_MODEL_GPT4O"),
            system="You are a helpful assistant.",
            messages=[msg],
        )
        for msg in base_messages
    ]
    gpt_responses = gpt_service.request_parallel(
        gpt_params, batch_size=2, batch_submit_interval=1.0, max_workers=2
    )
    print("GPT-4 parallel responses:", gpt_responses)

    # Test with Claude
    claude_service = get_service("claude_35_sonnet")
    claude_params = [
        LLMRequestParam(
            model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
            system="You are a helpful assistant.",
            messages=[msg],
        )
        for msg in base_messages
    ]
    claude_responses = claude_service.request_parallel(
        claude_params, batch_size=2, batch_submit_interval=1.0, max_workers=2
    )
    print("Claude parallel responses:", claude_responses)


if __name__ == "__main__":
    run_text_example()
    run_image_example(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images/【2】ねじ締結/1.jpg"
    )
    run_parallel_example()
