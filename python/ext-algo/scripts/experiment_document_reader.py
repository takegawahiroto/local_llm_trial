import os

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer import (
    CacheDecorator,
    DocumentReader,
    DocumentReaderResult,
    LLMServiceAdapter,
)

load_dotenv(override=True, verbose=True)

if __name__ == "__main__":

    # Initialize Claude client
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=120.0,
    )
    llm_service = LLMServiceAdapter(client)

    # ローカルキャッシュを有効化
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache", verbose=True)

    document_reader = DocumentReader(
        llm_service=llm_service,
        image_save_dir="data/20250204",
        model_name=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
    )
    pdf_path = (
        f"data/ドキュメント202501_03/ペダル監査/ペダルレイアウトガイドライン_250207.pdf"
    )
    result = document_reader.read(pdf_path)
    result.to_json_file(f"data/20250204/test_document_reader_ペダル.json")
    result = DocumentReaderResult.from_json_file(
        f"data/20250204/test_document_reader_ペダル.json"
    )
    for page_number in result.get_page_numbers():
        print(f"Page {page_number}:")
        print(result.get_page_content(page_number))
        image_path = result.get_page_image_path(page_number)
        if image_path:
            print(f"Image path: {image_path}")
        print("\n")
