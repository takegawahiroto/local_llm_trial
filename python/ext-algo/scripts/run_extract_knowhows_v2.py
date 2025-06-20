import json
import os
from datetime import datetime

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer.services.llm_v2 import (
    AzureOpenAI,
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
)
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)
load_dotenv()

PROMPT = """
製造ノウハウを以下の形式で構造化して抽出してください。

【抽出ルール】
- 熟練者の直接的な発言のみを使用し、推測は避ける
- 不完全な情報は「情報なし」と記載
- 曖昧な表現は「要確認」とマーク
- 発言に矛盾がある場合は新しい方を採用
- 全ての引用に[ref:行番号]を付記

出力形式：
---
■ ノウハウID: [連番]
□ 一行サマリー:
（条件）のときは、（アクション）をすべきである。なぜなら、（根拠）だからである。

□ 実践ポイント:
- アクション: [具体的に何をするか] [ref:行番号]
- 条件: [どのような状況で実施すべきか] [ref:行番号]
- 根拠: [なぜこのアクションが必要か] [ref:行番号]
- コツ: [効果的に実施するためのポイント] [ref:行番号]

□ 詳細情報:
- 実施者: [誰が行うべきか] [ref:行番号]
- 対象物: [何に対して行うか] [ref:行番号]
- タイミング: [いつ行うべきか] [ref:行番号]
- 場所: [どこで行うべきか] [ref:行番号]

□ 実施手順:
1. [手順1] [ref:行番号]
2. [手順2] [ref:行番号]
...

□ 注意事項:
- [重要な留意点] [ref:行番号]
- [失敗を防ぐためのポイント] [ref:行番号]

□ 事例:
- 成功事例: [効果が見られた具体例] [ref:行番号]
- 失敗事例: [問題が発生した具体例と教訓] [ref:行番号]

□ 引用:
- [ref:行番号]
  AI: [質問原文]
  熟練者: [回答原文]

出力:
"""


def extract_quote_context(messages: list, ref_index: int) -> str:
    """指定されたインデックスの発話を取得して引用文を作成"""
    quote = f"\n>{messages[ref_index]['content']}\n"
    return quote


def replace_refs_with_quotes(output: str, messages: list) -> str:
    """[ref: 数字]形式の参照を実際の引用に置き換え"""
    import re

    # [ref: 数字] のパターンを検出
    ref_pattern = r"\[ref:\s*(\d+)\]"

    # 見つかった全ての参照を実際の引用で置き換え
    def replace_func(match):
        ref_index = int(match.group(1))
        return extract_quote_context(messages, ref_index)

    return re.sub(ref_pattern, replace_func, output)


def main(dialogues: list[str]):
    # GPT-o1
    # llm_service = LLMServiceAdapter(
    #     AzureOpenAI(
    #         api_key=os.getenv("AZURE_OPENAI_API_KEY_O1"),
    #         api_version=os.getenv("AZURE_OPENAI_API_VERSION_O1"),
    #         azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT_O1"),
    #     )
    # )

    # Anthropic Bedrock
    llm_service = LLMServiceAdapter(
        AnthropicBedrock(
            aws_region=os.getenv("AWS_CLAUDE_REGION"),
            timeout=180.0,
        )
    )

    # main_prompt
    request_params = []
    for dialogue in dialogues:
        print("dialogue", dialogue)
        request_param = LLMRequestParam(
            # model=os.getenv("AZURE_OPENAI_MODEL_O1"),
            # model=os.getenv("AZURE_OPENAI_MODEL_O3_MINI"),
            model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
            system=PROMPT,
            messages=[LLMMessage(role="user", content=dialogue)],
        )
        request_params.append(request_param)
    data = llm_service.request_parallel(request_params)
    return data


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Run dialogue for knowledge transfer")
    parser.add_argument(
        "session_data_path",
        type=str,
        help="Path to save the session data JSON file",
    )

    args = parser.parse_args()
    session_data_path = args.session_data_path
    with open(session_data_path, encoding="utf-8") as f:
        session_data = json.load(f)

    # Get unique session indices
    session_indices = list(set(msg["session_idx"] for msg in session_data["messages"]))

    # Prepare dialogues for all sessions
    dialogues = []
    session_messages_list = []
    for session_idx in session_indices:
        print(f"Processing session {session_idx}")

        # Filter messages for current session
        session_messages = [
            msg for msg in session_data["messages"] if msg["session_idx"] == session_idx
        ]
        session_messages_list.append(session_messages)

        # Set dialogue for current session
        dialogue = ""
        for index, message in enumerate(session_messages):
            role = "熟練者" if message["role"] == "user" else "AI"
            dialogue += f"[{index}]{role}:" + message["content"] + "\n"
        dialogues.append(dialogue)

    # Process all sessions in parallel
    data_list = main(dialogues)

    # Save results for each session
    output_dir = "outputs"
    os.makedirs(output_dir, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    base_name = os.path.splitext(os.path.basename(session_data_path))[0]

    for session_idx, data in zip(session_indices, data_list):
        output_path = os.path.join(
            output_dir, f"{base_name}_session{session_idx}_knowhow_{timestamp}.md"
        )

        # Write to markdown file
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(data)

        logger.info(f"Saved knowhow for session {session_idx} to {output_path}")
