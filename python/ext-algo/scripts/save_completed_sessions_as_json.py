import json
import os
from pathlib import Path

import pandas as pd

from knowledge_transfer.core.session_data import SessionData
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)


def load_session_data(input_file: Path) -> dict:
    """セッションデータをJSONファイルから読み込む"""
    with open(input_file, "r", encoding="utf-8") as f:
        return json.load(f)


def export_messages_to_excel(messages: list, output_file: Path):
    """メッセージをExcelファイルに出力する"""
    df = pd.DataFrame(messages)
    df.to_excel(output_file, index=False)
    logger.info(f"Messages exported to {output_file}")


def save_completed_sessions_ph2(input_directory: str, output_directory: str) -> None:
    """
    Save completed sessions as JSON files and export to Excel.

    Args:
        input_directory (str): The directory containing the session data.
        output_directory (str): The directory to save the completed sessions.
    """
    # Create output directory if it doesn't exist
    os.makedirs(output_directory, exist_ok=True)

    for session_dir in os.listdir(input_directory):
        session_path = os.path.join(input_directory, session_dir, "status")

        # Skip if not a session file
        if not os.path.isfile(session_path):
            continue
        try:
            # Read the session file
            with open(session_path, "r", encoding="utf-8") as f:
                data = json.load(f)

            session_data = SessionData.model_validate(data)
            has_completed_sessions = session_data.next_active_session_idx > 0

            if has_completed_sessions:
                # Create output filename using session directory name
                output_name = f"{session_dir}.json"
                output_path = os.path.join(output_directory, output_name)

                # Save validated session data
                with open(output_path, "w", encoding="utf-8") as out_f:
                    json.dump(data, out_f, ensure_ascii=False, indent=2)
                    logger.info(f"Saved {output_name}")

                # Export to Excel in the same directory
                if "messages" in data:
                    excel_output_name = f"{session_dir}.xlsx"
                    excel_output_path = Path(output_directory) / excel_output_name
                    export_messages_to_excel(data["messages"], excel_output_path)

        except Exception as e:
            logger.error(f"Error saving session {session_dir}: {e}")
            continue


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Save completed sessions as JSON files and export to Excel."
    )
    parser.add_argument(
        "-i",
        "--input",
        type=str,
        default="data/toyota-session-data@20250617",
        help="Input directory containing the session data.",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=str,
        default="data/toyota-sessions_completed@20250617",
        help="Output directory to save the completed sessions.",
    )
    args = parser.parse_args()

    save_completed_sessions_ph2(args.input, args.output)
