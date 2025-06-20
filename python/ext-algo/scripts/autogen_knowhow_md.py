import shutil
from pathlib import Path

import yaml


def generate_agenda_knowhow(
    yaml_path: str | Path,
    output_dir: str | Path,
    pages: list[int],
    image_size: int = 600,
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

    for section in data["step_results"]["2.knowledge_extraction"]:
        # Get page number and check if it should be included
        page_num = section["page_numbers"][0]
        if page_num not in pages:
            continue

        image_path = section["input_param"]["image_path"]

        # Copy image file
        image_name = Path(image_path).name
        shutil.copy(image_path, images_dir / image_name)

        # Add image reference with size adjustment
        md_content.append(
            f'<img src="./images/{image_name}" alt="図{page_num}" width="{image_size}px">\n'
        )

        # Process knowledge items
        for topic_data in section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            md_content.append(f"\n- トピック: {topic}\n")

            # Add knowledge bullet points
            for item in topic_data["内容"]:
                if "知識" in item:
                    md_content.append(f"  - {item['知識']}")

        md_content.append("\n---\n")

    # Write markdown file
    output_md = output_dir / "knowhow.md"
    with open(output_md, "w", encoding="utf-8") as f:
        f.write("\n".join(md_content))


if __name__ == "__main__":
    generate_agenda_knowhow(
        yaml_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ギヤの基礎_20241105_1128.yaml",
        output_dir="data/demo/ギヤの基礎",
        pages=[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    )
    # generate_agenda_knowhow(
    #     yaml_path="/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ねじ締結_20241106_0324.yaml",
    #     output_dir="data/demo/ねじ締結",
    #     pages=[42, 43, 44, 45],
    # )
