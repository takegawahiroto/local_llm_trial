import json
import os
from pathlib import Path

from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from openai import AzureOpenAI

from knowledge_transfer.document_reader.interfaces.document_knowhow_extractor import (
    DocumentKnowhow,
)
from knowledge_transfer.document_reader.providers.document_chunker import (
    ChunkedDocument,
    DocumentChunk,
)
from knowledge_transfer.document_reader.providers.document_knowhow_extractor import (
    LLMDocumentKnowhowExtractor,
)
from knowledge_transfer.document_reader.providers.document_parser import (
    DocumentParsedResult,
)
from knowledge_transfer.services.cache_decorator import CacheDecorator
from knowledge_transfer.services.llm_v2 import LLMServiceAdapter


def main():
    # Load environment variables
    load_dotenv()

    # Azure OpenAI client
    # client = AzureOpenAI(
    #     api_key=os.getenv("AZURE_OPENAI_API_KEY_O1"),
    #     api_version=os.getenv("AZURE_OPENAI_API_VERSION_O1"),
    #     azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT_O1"),
    # )
    # model_name=os.getenv("AZURE_OPENAI_MODEL_O3_MINI")

    # claude 3.5 sonnet client
    client = AnthropicBedrock(aws_region=os.getenv("AWS_CLAUDE_REGION"), timeout=60.0)
    model_name = os.getenv("AWS_CLAUDE_MODEL_SONNET")

    llm_service = LLMServiceAdapter(client)
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache")

    # Initialize document knowhow extractor
    extractor = LLMDocumentKnowhowExtractor(
        llm_service=llm_service,
        model_name=model_name,
    )

    chunked_doc = ChunkedDocument.from_json_file(
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/20250204/ペダルレイアウトガイドライン_250207_chunked_v2.json"
    )

    contents = [chunk.format_pages() for chunk in chunked_doc.chunks]
    list_doc_knowhow = extractor.extract_batch(contents, raise_exception=True)
    merged_doc_knowhow = DocumentKnowhow.merge_multiple(list_doc_knowhow)

    # Save results to JSON file
    output_dir = Path("data/20250204")
    output_dir.mkdir(exist_ok=True)
    merged_doc_knowhow.to_json_file(
        f"{output_dir}/ペダルレイアウトガイドライン_250207_knowhow_v2_anthropic.json"
    )


if __name__ == "__main__":
    main()
