"""
検証結果報告書に向けたドキュメントからのノウハウ抽出のまとめ
"""

import os
import shutil
import time
from pathlib import Path

import yaml
from dotenv import load_dotenv
from pydantic import BaseModel

from knowledge_transfer.document_processor.document_processor import DocumentProcessor
from knowledge_transfer.document_processor.prompts import (
    system_prompt_knowledge_extraction,
    system_prompt_knowledge_modification,
)
from knowledge_transfer.document_processor.steps import (
    KnowledgeExtractor,
    KnowledgeModifier,
    TextExtractor,
)
from knowledge_transfer.utils.logger import get_logger

load_dotenv()
logger = get_logger(__name__)


class DocumentProcessorInput(BaseModel):
    document_path: str
    image_dir: str
    page_numbers: list[int]
    save_dir: str
    use_cache: bool = True
    context_filename: str = "context.yaml"
    knowhow_filename: str = "knowhow.md"

    @property
    def context_save_path(self):
        document_name = self.document_path.split("/")[-1].split(".")[0]
        save_dir = f"{self.save_dir}/{document_name}"
        os.makedirs(save_dir, exist_ok=True)
        return f"{save_dir}/{self.context_filename}"

    @property
    def md_save_dir(self):
        document_name = self.document_path.split("/")[-1].split(".")[0]
        save_dir = f"{self.save_dir}/{document_name}"
        os.makedirs(save_dir, exist_ok=True)
        return save_dir


def main_ver202412(dp_input: DocumentProcessorInput):
    start_time = time.time()
    llm = DocumentProcessor.setup_llm_client(use_cache=dp_input.use_cache)
    pipeline_steps = [
        TextExtractor(),
        KnowledgeExtractor(
            llm=llm,
            system_prompt=system_prompt_knowledge_extraction,
            model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
            include_parsed_text=True,
        ),
        KnowledgeModifier(
            llm=llm,
            system_prompt=system_prompt_knowledge_modification,
            model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
            include_parsed_text=True,
        ),
    ]
    dp = DocumentProcessor(
        document_path=dp_input.document_path,
        image_dir=dp_input.image_dir,
        page_numbers=dp_input.page_numbers,
        use_cache=dp_input.use_cache,
        llm=llm,
        pipeline_steps=pipeline_steps,
    )
    dp.run_all(save_path=dp_input.context_save_path)
    end_time = time.time()
    elapsed_time = end_time - start_time
    print(f"処理時間: {elapsed_time:.2f}秒")


def main_baseline(dp_input: DocumentProcessorInput):
    start_time = time.time()
    llm = DocumentProcessor.setup_llm_client(use_cache=dp_input.use_cache)
    pipeline_steps = [
        TextExtractor(),
        KnowledgeExtractor(
            llm=llm,
            system_prompt=system_prompt_knowledge_extraction,
            model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
            include_parsed_text=False,
        ),
    ]
    dp = DocumentProcessor(
        document_path=dp_input.document_path,
        image_dir=dp_input.image_dir,
        page_numbers=dp_input.page_numbers,
        use_cache=dp_input.use_cache,
        llm=llm,
        pipeline_steps=pipeline_steps,
    )
    dp.run_all(save_path=dp_input.context_save_path)
    end_time = time.time()
    elapsed_time = end_time - start_time
    print(f"処理時間: {elapsed_time:.2f}秒")


def generate_agenda_knowhow(
    yaml_path: str | Path,
    output_dir: str | Path,
    pages: list[int],
    image_size: int = 600,
    include_modification_process: bool = True,
    include_image_caption: bool = True,
    output_filename: str = "knowhow.md",
):
    """Generate markdown and copy images from knowledge YAML file

    Args:
        yaml_path: Path to input YAML file containing knowledge
        output_dir: Directory to output markdown and images
        pages: List of page numbers to include in markdown
    """
    with open(yaml_path) as f:
        data = yaml.safe_load(f)

    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    images_dir = output_dir / "images"
    images_dir.mkdir(exist_ok=True)

    # Generate markdown content
    md_content = []
    current_page = None

    for section in data["step_results"]["3.knowledge_modification"]:
        page_num = section["page_numbers"][0]
        if page_num not in pages:
            continue

        # Add page break if page number changes
        if current_page is not None and current_page != page_num:
            md_content.append("\n<div style='page-break-after: always;'></div>\n")
        current_page = page_num

        image_path = section["input_param"]["image_path"]
        image_name = Path(image_path).name
        shutil.copy(image_path, images_dir / image_name)
        md_content.append(
            f'<img src="./images/{image_name}" alt="図{page_num}" width="{image_size}px">\n'
        )

        if include_image_caption:
            # Add image explanation from knowledge extraction if available
            for section_ke in data["step_results"]["2.knowledge_extraction"]:
                if page_num in section_ke["page_numbers"]:
                    if "説明" in section_ke["data"]:
                        for explanation in section_ke["data"]["説明"]:
                            if "要約" in explanation:
                                # Add title/summary
                                md_content.append(f"\n**{explanation['要約']}**\n")
                            if "詳細" in explanation:
                                # Add detailed caption in blockquote
                                md_content.append(f"\n> {explanation['詳細']}\n")

        # Process knowledge items
        if "抽出された知識" in section["data"]:
            for topic_data in section["data"]["抽出された知識"]:
                topic = topic_data["トピック"]
                md_content.append(f"\n- トピック: {topic}\n")

                # Add knowledge bullet points
                for item in topic_data["内容"]:
                    if "知識" in item:
                        md_content.append(f"  - {item['知識']}")
                        # Add modification reason and original content if they exist
                        if include_modification_process:
                            if "修正理由" in item:
                                md_content.append(
                                    f"    - <span style='color: gray'>修正理由: {item['修正理由']}</span>"
                                )
                            if "修正前" in item:
                                md_content.append(
                                    f"    - <span style='color: gray'>修正前: {item['修正前']}</span>"
                                )
        else:
            md_content.append("  - !! エラー: 抽出された知識がありません。!!")

        md_content.append("\n---\n")

    # Write markdown file
    output_md = output_dir / output_filename
    with open(output_md, "w", encoding="utf-8") as f:
        f.write("\n".join(md_content))


if __name__ == "__main__":
    savedir = "/home/ec2-user/toyota-knowledge-transfer-algo/data/report_202412"
    savedir_baseline = (
        "/home/ec2-user/toyota-knowledge-transfer-algo/data/report_baseline"
    )

    ### ネジ資料 ###
    dp_input = DocumentProcessorInput(
        document_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/【2】ねじ締結.pdf",
        image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/【2】ねじ締結",
        page_numbers=list(range(42, 62)),
        save_dir=savedir,
        md_save_dir=savedir,
        context_filename="context_exp.yaml",
        knowhow_filename="knowhow_exp.md",
    )

    dp_input_baseline = dp_input.model_copy()
    dp_input_baseline.save_dir = savedir_baseline

    main_ver202412(dp_input)
    # main_baseline(dp_input_baseline)
    generate_agenda_knowhow(
        yaml_path=dp_input.context_save_path,
        output_dir=dp_input.md_save_dir,
        pages=dp_input.page_numbers,
        output_filename=dp_input.knowhow_filename,
    )

    ### ギヤ資料 ###
    dp_input = DocumentProcessorInput(
        document_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/デフ・ハイポイドギヤの基礎_01_26.pdf",
        image_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント/images_400/デフ・ハイポイドギヤの基礎_01_26",
        page_numbers=list(range(2, 27)),
        save_dir=savedir,
        context_filename="context_exp.yaml",
        knowhow_filename="knowhow_exp.md",
    )
    dp_input_baseline = dp_input.model_copy()
    dp_input_baseline.save_dir = savedir_baseline

    main_ver202412(dp_input)
    # main_baseline(dp_input_baseline)
    generate_agenda_knowhow(
        yaml_path=dp_input.context_save_path,
        output_dir=dp_input.md_save_dir,
        pages=dp_input.page_numbers,
        output_filename=dp_input.knowhow_filename,
    )
