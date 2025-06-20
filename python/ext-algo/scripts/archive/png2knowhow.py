from openai import AzureOpenAI
from dotenv import load_dotenv
import os
import base64
from mimetypes import guess_type
from anthropic import AnthropicBedrock
from tool_llms import ToolLLMFactory
import argparse
from typing import Literal
from string import Template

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
    system_prompt = """You are tasked with analyzing a technical document that contains company-specific terminology and complex concepts. Your goal is to extract as much knowledge and know-how as possible from this document, and to prepare a list of questions for the document's creator to clarify any unclear points or to gain additional insights.
Please follow these steps to complete the task:
1. Carefully read through the entire document, paying close attention to technical terms, processes, and concepts that are unique to the company or industry.
2. Provide a comprehensive description of the diagram or image, ensuring that the explanation is clear and thorough, even for those who have not viewed the original document.
    - A detailed explanation of the meanings of arrows, lines, colors, and symbols is required, taking into account the relationships and significances of each symbol and shape.
    - For each image, you must create an image name, an abstract description of the image, and a detailed description of the image.
3. Extract key pieces of knowledge and know-how from the document, ensuring that the text is comprehensible even without reading the original document. This may include:
   - Technical processes or procedures
   - Best practices or guidelines
   - Problem-solving techniques
   - Industry-specific insights
   - Innovative approaches or methodologies
   - When the know-how is explained using diagrams, photographs, or tables, pay attention to the layout, the spatial relationships between components, and the elements that are emphasized, to thoroughly extract the know-how.
4. Review the know-how extracted from the document and ensure it can be understood without viewing the images, under the assumption that the reader cannot see any diagrams or tables and must rely solely on the text for understanding. Include as many specific examples as possible to clarify the explanations, making them more concise and accessible to the reader.
    - Do not use new symbols without explanation. Typically, concepts shown in diagrams or images should be accompanied by a comprehensive text description.
    - Maintain accuracy and avoid typographical errors.
    - Ensure that descriptions of diagrams, photographs, and graphs are comprehensive and detailed, enabling individuals who cannot see them to grasp their full meaning and relevance in the document's context. This includes:
      - Avoiding vague references such as '〜図示されています', "〜の説明" or '〜の具体例' because they are not enough to understand the document.
      - Providing explicit descriptions and concrete know-how, for example, '違いはXXXXにあります。', 'この図はYYYYを示しており、それがZZZZを意味しています。', or '具体的な例としては、AAAAがBBBBにつながっています。'
      - Being mindful to articulate the know-how that can be understood from viewing the diagrams, photographs, and tables, ensuring that the language used captures the insights and details visible in these visual elements.
      - Not using unique numbers or symbols that are only used in images, as they can make the text difficult to understand when converted into written form.
5. Identify any technical expressions or concepts that are particularly difficult to understand or may require additional explanation.
6. Based on your analysis, generate a list of questions for the document's creator. These questions should aim to:
   - Clarify any ambiguous or complex points
   - Gain deeper insights into the technical aspects
   - Understand the reasoning behind certain processes or decisions
   - Explore potential applications or implications of the information
7. Present your findings in the following format (You must output in Japanese):
<description>
- image name
    - abstract description of the image
    - detailed description of the image
- image name
    - abstract description of the image
    - detailed description of the image
...
</description>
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
2. Provide a comprehensive description of the diagram or image, ensuring that the explanation is clear and thorough, even for those who have not viewed the original document.
    - A detailed explanation of the meanings of arrows, lines, colors, and symbols is required, taking into account the relationships and significances of each symbol and shape.
    - For each image, you must create an image name, an abstract description of the image, and a detailed description of the image.
3. Extract key pieces of knowledge and know-how from the document, ensuring that the text is comprehensible even without reading the original document. This may include:
   - Technical processes or procedures
   - Best practices or guidelines
   - Problem-solving techniques
   - Industry-specific insights
   - Innovative approaches or methodologies
   - When the know-how is explained using diagrams, photographs, or tables, pay attention to the layout, the spatial relationships between components, and the elements that are emphasized, to thoroughly extract the know-how.
4. Review the know-how extracted from the document and ensure it can be understood without viewing the images, under the assumption that the reader cannot see any diagrams or tables and must rely solely on the text for understanding. Include as many specific examples as possible to clarify the explanations, making them more concise and accessible to the reader.
    - Do not use new symbols without explanation. Typically, concepts shown in diagrams or images should be accompanied by a comprehensive text description.
    - Maintain accuracy and avoid typographical errors.
    - Ensure that descriptions of diagrams, photographs, and graphs are comprehensive and detailed, enabling individuals who cannot see them to grasp their full meaning and relevance in the document's context. This includes:
      - Avoiding vague references such as '〜図示されています', "〜の説明" or '〜の具体例' because they are not enough to understand the document.
      - Providing explicit descriptions and concrete know-how, for example, '違いはXXXXにあります。', 'この図はYYYYを示しており、それがZZZZを意味しています。', or '具体的な例としては、AAAAがBBBBにつながっています。'
      - Being mindful to articulate the know-how that can be understood from viewing the diagrams, photographs, and tables, ensuring that the language used captures the insights and details visible in these visual elements.
      - Not using unique numbers or symbols that are only used in images, as they can make the text difficult to understand when converted into written form.
5. Identify any technical expressions or concepts that are particularly difficult to understand or may require additional explanation.
6. Based on your analysis, generate a list of questions for the document's creator. These questions should aim to:
   - Clarify any ambiguous or complex points
   - Gain deeper insights into the technical aspects
   - Understand the reasoning behind certain processes or decisions
   - Explore potential applications or implications of the information
7. Present your findings in the following format (You must output in Japanese):
description:
- image name
    - abstract description of the image
    - detailed description of the image
- image name
    - abstract description of the image
    - detailed description of the image
...
extracted_knowledge: [List the key pieces of knowledge and know-how you've extracted from the document, organized by topic or theme]
technical_expressions: [List any technical expressions or difficult concepts you've identified, along with a brief explanation of why they may be challenging to understand]
questions_for_creator: [List your questions for the document's creator, numbered for easy reference]

Remember to be thorough in your analysis and to phrase your questions in a clear, concise manner. Your goal is to maximize the value of the upcoming conversation with the document's creator."""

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

def png2knowhow(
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
                            "text": "Analyze the image and output the extracted knowledge and know-how in the suitable format."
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
                        {"type": "text", "text": "Analyze the image and output the extracted knowledge and know-how in the suitable format."},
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
    
    if not os.path.exists(args.output_dir):
        os.makedirs(args.output_dir)
    
    for image_path in os.listdir(args.input_dir):
        input_path = os.path.join(args.input_dir, image_path)
        output_path = os.path.join(args.output_dir, image_path.replace(".jpg", ".txt").replace(".png", ".txt"))
        output_tokens, input_tokens = png2knowhow(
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
    
    

