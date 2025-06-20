import json
from pathlib import Path

from knowledge_transfer.document_reader.interfaces.document_knowhow_extractor import (
    DocumentKnowhow,
)
from knowledge_transfer.document_reader.interfaces.document_markdown_builder import (
    MarkdownBuildConfig,
)
from knowledge_transfer.document_reader.providers.document_markdown_builder import (
    DocumentMarkdownBuilder,
)


def main():
    # Load knowhow data from JSON file
    input_path = Path("data/20250204/ペダルレイアウトガイドライン_250207_knowhow.json")
    document_knowhow = DocumentKnowhow.from_json_file(str(input_path))

    # Configure markdown builder
    config = MarkdownBuildConfig(
        heading_prefix="#",
        list_prefix="*",
        new_line="\n",
        indent_size=2,
        section_separator="---",
    )

    # Initialize markdown builder
    markdown_builder = DocumentMarkdownBuilder(
        config=config, group_by_fields=["page", "topic"]
    )

    # Build markdown
    markdown_content = markdown_builder.build(document_knowhow)

    # Save markdown to file
    output_path = input_path.parent / f"{input_path.stem}_markdown.md"
    with open(output_path, "w", encoding="utf-8") as f:
        f.write(markdown_content)


if __name__ == "__main__":
    main()
