"""
対話システムを実行するためのメインスクリプト

使用例:
1. デフォルト設定での基本的な使用方法:
    poetry run python scripts/run_dialogue.py
    以下のデフォルト設定で実行します:
    - 質問リスト: data/question_info/question_info_neji.json
    - 対話履歴: data/dialogue/dialogue_history_[実行日時].json
    - LLMモデル: gpt-4o
    - ノウハウ形式: qa_based

2. カスタム設定での実行:
    poetry run python scripts/run_dialogue.py \
        --question_info_path "data/dialogue/my_questions.json" \
        --dialogue_history_path "data/dialogue/my_history.json" \
        --model_name "claude_35_sonnet" \
        --knowhow_format "topic_based" \
        --session_idx 1

必要な環境変数:
以下のいずれかの設定が必要です
- AZURE_OPENAI_MODEL_GPT4O: GPT-4モデルの設定
- AWS_CLAUDE_MODEL_SONNET: Claude-3 Sonnetモデルの設定
"""

import argparse
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

from knowledge_transfer import run_dialogue

load_dotenv()
parser = argparse.ArgumentParser(description="Run dialogue system")
parser.add_argument(
    "--question_info_path",
    type=str,
    default=str(Path("data") / "question_info" / "question_info_neji.json"),
    help="質問リストのパスを格納",
)
parser.add_argument(
    "--dialogue_history_path",
    type=str,
    default=str(
        Path("data")
        / "dialogue"
        / f"dialogue_history_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
    ),
    help="対話履歴を保存するパス。デフォルトでは実行日時がファイル名に付与されます",
)
parser.add_argument(
    "--model_name",
    type=str,
    choices=["gpt-4o", "claude_35_sonnet"],
    default="gpt-4o",
    help="使用するLLMの種類（gptまたはclaude）",
)
parser.add_argument(
    "--knowhow_format",
    type=str,
    choices=["topic_based", "qa_based"],
    default="qa_based",
    help="ノウハウの生成形式",
)
parser.add_argument(
    "--session_idx",
    type=int,
    default=0,
    help="質問リストの中で今回取り扱うセッションのインデックス",
)
parser.add_argument(
    "--override",
    action="store_true",
    help="対話履歴を上書きするかどうか（指定した場合は上書き）",
)

args = parser.parse_args()


if __name__ == "__main__":
    run_dialogue(
        question_info_path=args.question_info_path,
        dialogue_history_path=args.dialogue_history_path,
        model_name=args.model_name,
        knowhow_format=args.knowhow_format,
        session_idx=args.session_idx,
        override_history=args.override,
    )
