"""
実験結果からxlsxを作成するスクリプト
"""

from pathlib import Path

import pandas as pd
import yaml

# Excelファイルとして保存（openpyxlを使用）
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils.dataframe import dataframe_to_rows


def dict2str(data: dict) -> str:
    return yaml.dump(
        data, default_flow_style=False, allow_unicode=True, indent=2, line_break="\n"
    )


def process_knowledge(data: dict) -> dict:
    extracted_knowledge = data.get("抽出された知識", [])
    result = {}
    for topic in extracted_knowledge:
        topic_name = topic.get("トピック", "")
        knowledge_list = [item.get("知識", "") for item in topic.get("内容", [])]
        result[topic_name] = knowledge_list
    return result


def process_question(data: dict) -> dict:
    questions = data.get("作成者への質問", [])
    result = {}
    for index, question in enumerate(questions, 1):
        question_key = f"質問{index}"
        result[question_key] = {
            "質問内容": question.get("質問内容", ""),
            "質問の類型": question.get("カテゴリ", ""),
            "質問の目的": question.get("目的", ""),
        }
    return result


def main(experiment_dir: Path):
    # 資料の名前を抽出
    document_name = experiment_dir.name
    print(f"Processing document: {document_name}")

    # 結果を格納する辞書
    results = {}
    # ページごとのyamlファイルを処理
    for yaml_file in sorted(experiment_dir.glob("*.yaml")):
        parts = yaml_file.stem.split("_")
        page_no = parts[0]
        print(f"Processing page: {page_no}")
        file_type = "_".join(parts[1:])

        with open(yaml_file, "r", encoding="utf-8") as f:
            raw_data = yaml.safe_load(f)
            data = raw_data.get("data", {})

        # 各ファイルタイプに応じてデータを抽出
        if page_no not in results:
            results[page_no] = {
                "document_name": document_name,
                "page_no": page_no,
                "knowledge": "",
                "question": "",
            }

        if file_type == "knowledge":
            results[page_no]["knowledge"] = dict2str(process_knowledge(data))
        elif file_type == "question":
            results[page_no]["question"] = dict2str(process_question(data))

    # DataFrameを作成し、page_noでソート
    df = pd.DataFrame(list(results.values()))
    df["page_no"] = df["page_no"].astype(int)  # page_noを整数型に変換
    df = df.sort_values("page_no")

    wb = Workbook()
    ws = wb.active

    # DataFrameの内容をワークシートに書き込む
    for r_idx, row in enumerate(dataframe_to_rows(df, index=False, header=True), 1):
        for c_idx, value in enumerate(row, 1):
            cell = ws.cell(row=r_idx, column=c_idx, value=value)
            if r_idx == 1:
                cell.font = Font(name="Meiryo", bold=True)
            else:
                cell.font = Font(name="Meiryo")
            cell.alignment = Alignment(wrapText=True, vertical="top")

    # 1行目を固定
    ws.freeze_panes = "A2"

    # Excelファイルを保存
    excel_file = experiment_dir / f"{document_name}_results.xlsx"
    wb.save(str(excel_file))
    print(f"Results saved to {excel_file}")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Create Excel file from experiment results."
    )
    parser.add_argument(
        "experiment_dir", type=str, help="Path to the experiment directory"
    )
    args = parser.parse_args()

    main(Path(args.experiment_dir))
