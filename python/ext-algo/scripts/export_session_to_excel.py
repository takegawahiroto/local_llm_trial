"""
セッションデータを整理してExcelファイルに出力するスクリプト
"""

import argparse
import json
from pathlib import Path

import pandas as pd


def load_session_data(input_file: Path) -> dict:
    """セッションデータをJSONファイルから読み込む"""
    with open(input_file, "r", encoding="utf-8") as f:
        return json.load(f)


def export_messages_to_excel(messages: list, output_file: Path):
    """メッセージをExcelファイルに出力する"""
    df = pd.DataFrame(messages)
    df.to_excel(output_file, index=False)
    print(f"Messages exported to {output_file}")


def main():
    parser = argparse.ArgumentParser(
        description="セッションデータをExcelファイルに整理して出力します"
    )
    parser.add_argument("input_file", type=str, help="入力JSONファイルのパス")
    parser.add_argument(
        "-o",
        "--output",
        type=str,
        default="session_messages.xlsx",
        help="出力Excelファイルのパス (デフォルト: session_messages.xlsx)",
    )

    args = parser.parse_args()

    input_path = Path(args.input_file)
    output_path = Path(args.output)

    # JSONデータを読み込む
    status_data = load_session_data(input_path)

    # メッセージを抽出してExcelに出力
    export_messages_to_excel(status_data["messages"], output_path)


if __name__ == "__main__":
    main()
