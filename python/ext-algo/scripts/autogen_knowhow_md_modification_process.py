import shutil
from pathlib import Path

import yaml
from PIL import Image

from knowledge_transfer.dialogue.question import Question


def generate_agenda_knowhow(
    yaml_path: str | Path,
    output_dir: str | Path,
    pages: list[int],
    image_size: int = 600,
    include_modification_process: bool = True,
    include_questions: bool = False,
):
    """Generate markdown and copy images from knowledge YAML file

    Args:
        yaml_path: Path to input YAML file containing knowledge
        output_dir: Directory to output markdown and images
        pages: List of page numbers to include in markdown
    """
    # Load YAML
    with open(yaml_path) as f:
        data = yaml.safe_load(f)

    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    # Create images directory
    images_dir = output_dir / "images"
    images_dir.mkdir(exist_ok=True)

    # Generate markdown content
    md_content = []

    # Process each knowledge extraction section

    for section in data["step_results"]["3.knowledge_modification"]:
        # Get page number and check if it should be included
        page_num = section["page_numbers"][0]
        if page_num not in pages:
            continue

        # Add page number heading
        md_content.append(f"\n## p.{page_num}\n")

        image_path = section["input_param"]["image_path"]

        # Copy image file with reduced DPI
        image_name = Path(image_path).name
        with Image.open(image_path) as img:
            img.save(images_dir / image_name, dpi=(144, 144))  # Reduce DPI to 144

        # Add image reference with size adjustment
        md_content.append(
            f'<img src="./images/{image_name}" alt="図{page_num}" width="{image_size}px">\n'
        )

        # Process knowledge items
        for topic_data in section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            # md_content.append("## 資料からの抽出ノウハウ")
            md_content.append(f"\n- トピック: {topic}\n")

            # Add knowledge bullet points
            for item in topic_data["内容"]:
                if "知識" in item:
                    md_content.append(f"  - {item['知識']}")

                    if include_modification_process:
                        # Add modification reason and original content if they exist
                        if "修正理由" in item:
                            md_content.append(
                                f'    - <span style="color: #666666">修正理由: {item["修正理由"]}</span>'
                            )
                        if "修正前" in item:
                            md_content.append(
                                f'    - <span style="color: #666666">修正前: {item["修正前"]}</span>'
                            )

        if include_questions:
            # 別ステップの情報を加える
            md_content.append("## 作成者への質問")
            for section_q in data["step_results"]["5.question_generation"]:
                page_num_q = section_q["page_numbers"][0]
                if page_num_q == page_num:
                    for question in section_q["data"]["作成者への質問"]:
                        try:
                            question_val = Question(
                                category=question.get("カテゴリ", ""),
                                knowledge_content=question.get("ノウハウ内容", ""),
                                unclear_points=question.get("不明点", ""),
                                hypothetical_answer=question.get("仮説的な回答", ""),
                                current_understanding=question.get("現在の理解", ""),
                                purpose=question.get("目的", ""),
                                document_relevance=question.get("資料との関連", ""),
                                content=question.get("質問内容", ""),
                                page_name=f"p.{page_num}",
                                session_idx=0,
                            )
                            md_content.append(
                                f"""- {question_val.content}

    - <span style="color: #666666">質問の目的: {question_val.purpose}</span>
    - <span style="color: #666666">関連するノウハウ: {question_val.knowledge_content}</span>
    - <span style="color: #666666">知識類型: {question_val.category}</span>
    - <span style="color: #666666">不明瞭な点: {question_val.unclear_points}</span>
    - <span style="color: #666666">仮説的回答: {question_val.hypothetical_answer}</span>
    - <span style="color: #666666">現在の理解: {question_val.current_understanding}</span>
    - <span style="color: #666666">資料の趣旨との関連: {question_val.document_relevance}</span>

"""
                            )

                        except Exception as e:
                            print(f"error parsing question: {e}")

        md_content.append("\n---\n")

    # Write markdown file
    output_md = output_dir / "knowhow.md"
    with open(output_md, "w", encoding="utf-8") as f:
        f.write("\n".join(md_content))


if __name__ == "__main__":
    # generate_agenda_knowhow(
    #     yaml_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ギヤの基礎_test_20241122_0636.yaml",
    #     output_dir="data/demo/ギヤの基礎_modified_v2",
    #     pages=[2, 3, 4, 5, 6],
    # )
    # generate_agenda_knowhow(
    #     yaml_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ねじ締結_20241106_0324.yaml",
    #     output_dir="data/demo/ねじ締結",
    #     pages=[42, 43, 44, 45],
    # )
    page_numbers_1 = [82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96]
    page_numbers_2 = [98, 99, 100, 101, 102, 103, 104, 105, 106]
    page_numbers = page_numbers_1 + page_numbers_2
    generate_agenda_knowhow(
        yaml_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/5_EM_test_20250125_1044.yaml",
        output_dir="data/demo/EM",
        pages=page_numbers,
        include_modification_process=False,
        include_questions=False,
    )
