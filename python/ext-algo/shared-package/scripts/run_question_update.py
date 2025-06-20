"""
質問リストを更新するためのスクリプト

使用例:
1. デフォルト設定での基本的な使用方法:
    poetry run python scripts/run_question_update.py
    以下のデフォルト設定で実行します:
    - 質問リスト: data/question_info/question_info_giya.json
    - 対話履歴: data/dialogue/dialogue_history_sample_giya.json
    - 更新後の保存先: data/question_info/updated_question_info_giya.json
    - LLMモデル: gpt-4o
    - セッションインデックス: 1

2. カスタム設定での実行:
    poetry run python scripts/run_question_update.py \
        --question_info_path "data/question_info/my_questions.json" \
        --updated_question_info_save_path "data/question_info/updated_questions.json" \
        --dialogue_history_path "data/dialogue/my_history.json" \
        --model_name "gpt-4o" \
        --session_idx 2

必要な環境変数:
以下のいずれかの設定が必要です
- AZURE_OPENAI_MODEL_GPT4O: GPT-4oモデルの設定
- AWS_CLAUDE_MODEL_SONNET: Claude-3 Sonnetモデルの設定
"""

import argparse
from pathlib import Path

from dotenv import load_dotenv

from knowledge_transfer import update_question

load_dotenv()

parser = argparse.ArgumentParser(description="Run dialogue system")
parser.add_argument(
    "--question_info_path",
    type=str,
    default=str(Path("data") / "question_info" / "question_info_giya.json"),
    help="質問リストのパスを格納",
)
parser.add_argument(
    "--updated_question_info_save_path",
    type=str,
    default=str(Path("data") / "question_info" / "updated_question_info_giya.json"),
    help="更新後の質問リストの保存先",
)
parser.add_argument(
    "--session_idx",
    type=int,
    default=1,
    help="更新したい質問リストの属するセッションのインデックスを格納",
)
parser.add_argument(
    "--dialogue_history_path",
    type=str,
    default=str(Path("data") / "dialogue" / "dialogue_history_sample_giya.json"),
    help="対話履歴が保存されているパス",
)
parser.add_argument(
    "--model_name",
    type=str,
    choices=["gpt-4o", "claude_35_sonnet"],
    default="gpt-4o",
    help="LLMの種類",
)

args = parser.parse_args()

if __name__ == "__main__":
    update_question(
        question_info_path=args.question_info_path,
        updated_question_info_save_path=args.updated_question_info_save_path,
        dialogue_history_path=args.dialogue_history_path,
        model_name=args.model_name,
        session_idx=args.session_idx,
    )
