import os

from dotenv import load_dotenv
from openai import AzureOpenAI

from knowledge_transfer.document_reader.providers.document_chunker import (
    DocumentPage,
    LLMDocumentChunker,
)
from knowledge_transfer.services.cache_decorator import CacheDecorator
from knowledge_transfer.services.llm_v2 import LLMServiceAdapter

load_dotenv()


def main():
    # Initialize LLM service
    client = AzureOpenAI(
        api_key=os.getenv("AZURE_OPENAI_API_KEY"),
        api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
        azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
    )
    llm_service = LLMServiceAdapter(client)
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache")

    # Create document chunker
    chunker = LLMDocumentChunker(
        llm_service,
        max_chunk_size=20,
        model=os.getenv("AZURE_OPENAI_MODEL_GPT4O_MINI"),
        n_memory=3,
    )

    # Create sample document pages

    html_path_template = "data/20250204/ペダルレイアウトガイドライン_250207_html/ペダルレイアウトガイドライン_250207_{i}_v2.html"
    pages = list(range(1, 13))
    doc_pages = []
    for i in pages:
        html_path = html_path_template.format(i=i)
        with open(html_path, "r", encoding="utf-8") as f:
            content = f.read()
        doc_pages.append(DocumentPage(page_number=i, content=content))

    # Process document into chunks
    chunked_doc = chunker.chunk_document(doc_pages)
    chunked_doc.to_json_file(
        "data/20250204/ペダルレイアウトガイドライン_250207_chunked_v2.json"
    )

    # Print results
    # print("Document chunks:")
    # for i, chunk in enumerate(chunked_doc.chunks, 1):
    #     print(f"\nChunk {i}:")
    #     print(f"Title: {chunk.title}")
    #     print(f"Summary: {chunk.summary}")
    #     print("Pages:")
    #     for page in chunk.pages:
    #         print(f"- {page}")

    print(chunked_doc.generate_document_overview())


if __name__ == "__main__":
    main()
