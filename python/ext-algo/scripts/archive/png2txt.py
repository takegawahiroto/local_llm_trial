from openai import AzureOpenAI
from dotenv import load_dotenv
import os
import base64
from mimetypes import guess_type
from anthropic import AnthropicBedrock
from tool_llms import ToolLLMFactory
import argparse
from typing import Literal

argparser = argparse.ArgumentParser()
argparser.add_argument("--input_dir", type=str, help="Path to the directory containing the images to convert to text")
argparser.add_argument("--output_dir", type=str, help="Path to the directory to save the output text files")
argparser.add_argument("--model", type=str, choices=["gpt-4o", "claude_35_sonnet"], help="使用モデル")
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
    system_prompt = """
You are a veteran engineer at an automobile company.
You will now receive an image corresponding to one page of a document containing essential know-how needed at the automobile company.
Your mission is to accurately convert the text, tables, and diagrams contained in this image into text.

Important Notes:
- Please maintain the order of text, diagrams, and tables as much as possible while converting them into text.
- This output will be used for further inference by the LLM. Especially for diagrams and tables, ensure that there are no recognition discrepancies and that the information content does not increase or decrease.
- Do not add unnecessary information or omit any information.
- Please output as a string.
"""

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
    system_prompt = """
You are a veteran engineer at an automobile company.
You will now receive an image corresponding to one page of a document containing essential know-how needed at the automobile company.
Your mission is to accurately convert the text, tables, and diagrams contained in this image into text.

Important Notes
- Please maintain the order of text, diagrams, and tables as much as possible while converting them into text.
- This output will be used for further inference by the LLM. Especially for diagrams and tables, ensure that there are no recognition discrepancies and that the information content does not increase or decrease.
- Do not add unnecessary information or omit any information.
- Please output as a string.
"""

# Function to encode a local image into data URL 
# cited from: https://learn.microsoft.com/ja-jp/azure/ai-services/openai/how-to/gpt-with-vision?tabs=python%2Csystem-assigned%2Cresource
def local_image_to_data(image_path):
    # Guess the MIME type of the image based on the file extension
    mime_type, _ = guess_type(image_path)
    if mime_type is None:
        mime_type = 'application/octet-stream'  # Default MIME type if none is found

    # Read and encode the image file
    with open(image_path, "rb") as image_file:
        base64_encoded_data = base64.b64encode(image_file.read()).decode('utf-8')

    # Construct the data URL
    return base64_encoded_data, mime_type


def run_simple_claude(system: str, messages: list[dict], model=os.getenv("AWS_CLAUDE_MODEL_SONNET")):
    res = llm.run(
        system=system,
        model=model,
        max_tokens=2048,
        messages=messages
    )
    return res

def run_simple_gpt(messages: list[dict], model=os.getenv("AZURE_OPENAI_MODEL_GPT4")):
    response = llm.run(
        model=model,
        messages=messages
    )
    return response

def png2txt(
    input_path: str,
    output_path: str,
    system_prompt: str,
    model: Literal["gpt-4o", "claude_35_sonnet"]
):
    """
    Convert a PNG image to a text file.
    - input_path: path to the PNG image
    - system_prompt: system prompt
    - output_path: path to the output text file (.txt)
    - model: model to use
    """
    
    image_data, mime_type = local_image_to_data(input_path)
    if model == "claude_35_sonnet":
        res = run_simple_claude(
            system=system_prompt,
            messages=[
                {
                    "role": "user", 
                    "content": [
                        {
                            "type": "text",
                            "text": "この画像に含まれるテキスト・表・図を正しくテキスト化してください。"
                        },
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": mime_type,
                                "data": image_data,
                            }
                        }
                    ]
                }
            ]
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
                        {"type": "text", "text": "この画像に含まれるテキスト・表・図を正しくテキスト化してください。"},
                        {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{image_data}"}}
                    ]
                }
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
    
    os.makedirs(args.output_dir)
    
    for image_path in os.listdir(args.input_dir):
        input_path = os.path.join(args.input_dir, image_path)
        output_path = os.path.join(args.output_dir, image_path.replace(".jpg", ".txt").replace(".png", ".txt"))
        output_tokens, input_tokens = png2txt(
            input_path=input_path,
            output_path=output_path,
            system_prompt=system_prompt,
            model=args.model
        )
        output_tokens_sum += output_tokens
        input_tokens_sum += input_tokens
        image_num += 1

    print(args.input_dir.split("/")[-1])
    print(f"output_tokens (avg.): {output_tokens_sum / image_num}")
    print(f"input_tokens (avg.): {input_tokens_sum / image_num}")

if __name__ == "__main__":
    main(args)
    
    

