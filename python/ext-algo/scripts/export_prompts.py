import argparse
from pathlib import Path

from knowledge_transfer.document_processor.prompts import (
    system_prompt_knowledge_extraction,
    system_prompt_knowledge_modification,
    system_prompt_question_creation,
    system_prompt_summarize,
)


def export_prompts(output_dir: Path):
    prompts = {
        "knowledge_extraction": system_prompt_knowledge_extraction,
        "knowledge_modification": system_prompt_knowledge_modification,
        "question_creation": system_prompt_question_creation,
        "summarize": system_prompt_summarize,
    }

    output_dir = Path(output_dir)
    output_dir.mkdir(exist_ok=True)

    # 各プロンプトを個別のテキストファイルとして出力
    for name, prompt in prompts.items():
        output_path = output_dir / f"{name}.md"
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(prompt)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--output-dir",
        type=str,
        default="exported_prompts",
        help="出力先ディレクトリのパス",
    )
    args = parser.parse_args()

    export_prompts(args.output_dir)
