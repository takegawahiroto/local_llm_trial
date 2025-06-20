import json
import os
import time
import traceback
from string import Template

from knowledge_transfer.services.llm_v2 import LLMMessage, LLMRequestParam
from knowledge_transfer.utils.logger import get_logger
from scripts.archive.run_llm_v2 import get_service

logger = get_logger(__name__)


class DialogueEvaluateAgent:

    def __init__(self):
        self.entire_dialogue = ""
        self.system_prompt = """
タスク:
    この対話履歴を評価して、より目的を達成するためにはassistantがどのような質問をするべきか、またはどのような対話をすべきかを考えてください。
    全体的な批評、詳細な批評の2つの観点から、assistantに対してフィードバックをできる限り提供してください。

ルール:
    ・批評とは、良い点、悪い点、改善点などを指します。
    ・具体的にどういったところが、目的の達成に寄与しているか、改善できるか、または妨げているかを相手の返答も踏まえて考えてください。
    ・全体的な批評、詳細な批評は複数ある場合があります。漏れなく書いてください。
    ・批評はその根拠を示すことが重要です。
    ・以下の観点について特に注意して評価してください：
        1. 質問の段階性：一度に全ての要素を質問せず、会話の往復で段階的に引き出せているか
        2. 簡潔性：形式的なお礼など冗長な表現を避けているか
        3. 対話の効率性：「オウム返し」を避け、熟練者の回答に対して建設的な意見や質問を提示できているか

目的:
    次の会話は、assistant(AI)とuser(とあるトピックの熟練者)の間で行われる知識移転の履歴です。
    assistantは、userが持っている潜在的知見とその適用条件やuserの個人的な実経験とそれに基づいたノウハウについての知見を漏れなく集めることを目的に質問をしています。

回答ルール：
    consideration_pointは、具体的に示してください。
    improved_questionは結果のみ記載し、理由は記載しないでください。
    relevant_partは、該当するassistantの発言とuserの返答の原文を絶対に改変せずそのまま出力してください。
    回答文章以外の出力は行いません。
    回答はJSON形式で返答してください。
    各文字列はダブルクォートで囲んでください。

出力:
Output format
```json
{
    "content": {
        "全体的な批評": [
            {
                "consideration_point": "(批評の観点)",
                "improve_plan": "(どのような質問をすれば良いかの観点)"
            }
        ],
        "詳細な批評": [
            {
                "consideration_point": "(批評の観点)",
                "relevant_part": {
                    "assistant": "(assistantの発言)",
                    "user": "(userの返答)"
                },
                "improved_question": "(どんな質問をすれば良いかの具体例)"
            }
        ]
    }
}

```
"""
        self.user_prompt = Template(
            """
対話履歴:
${entire_dialogue}
"""
        )
        self.llm_service = get_service("gpt-4o")
        self.model = os.getenv("AZURE_OPENAI_MODEL_GPT4O_MINI")

    def set_dialogue(
        self,
        session_js: dict,
    ):
        self.entire_dialogue = ""
        for message in session_js["messages"]:
            self.entire_dialogue += message["role"] + ":" + message["content"] + "\n"

    def evaluate(
        self,
    ) -> str:

        request_param = LLMRequestParam(
            model=self.model,
            system=self.system_prompt,
            messages=[
                LLMMessage(
                    role="user",
                    content=self.user_prompt.substitute(
                        entire_dialogue=self.entire_dialogue,
                    ),
                )
            ],
        )

        data = self.llm_service.request_json(request_param)
        content = data.get("content", "")
        return content


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Run dialogue for knowledge transfer")
    parser.add_argument(
        "-s",
        "--session_data_path",
        type=str,
        required=True,
        help="Path to save the session data JSON file",
    )
    args = parser.parse_args()
    session_data_path = args.session_data_path

    # evaluate dialogue
    agent = DialogueEvaluateAgent()
    try:
        with open(session_data_path, encoding="utf-8") as f:
            session = json.load(f)
        agent.set_dialogue(session)
        print(agent.evaluate())
    except Exception as e:
        logger.error(f"Failed to evaluate dialogue: {e}")
        traceback.print_exc()
