import os
from pathlib import Path

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer.document_reader.providers.document_parser import (
    LLMDocumentParser,
    LLMImageParser,
)
from knowledge_transfer.services.cache_decorator import CacheDecorator
from knowledge_transfer.services.llm_v2 import LLMServiceAdapter

load_dotenv()

if __name__ == "__main__":

    # Initialize Claude client
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=60.0,
    )
    llm_service = LLMServiceAdapter(client)
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache", verbose=True)
    image_parser = LLMImageParser(
        llm_service=llm_service,
        model_name=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
        n_memory=2,
    )

    # pdf_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/ドキュメント202501_03/ねじ締結/01.pdf"
    pdf_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/ドキュメント202501_03/ペダル監査/ペダルレイアウトガイドライン_250207.pdf"
    pdf_name = Path(pdf_path).stem
    save_dir = "data/20250204"

    # Create output directory if it doesn't exist
    output_dir = Path(save_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    parser = LLMDocumentParser(image_dir=save_dir, image_parser=image_parser)
    result = parser.parse(pdf_path)

    # Convert result to dict for YAML serialization
    for page in result.pages:
        page.page_content_to_html(output_dir / f"{pdf_name}_{page.page_number}_v2.html")

    # Convert result to json
    result.to_json_file(output_dir / f"{pdf_name}.json")
