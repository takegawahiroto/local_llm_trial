"""
アクションごとのプロンプト
"""

import json
from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from .shared_setting import PERSONA_HEARING_EXAMPLE_PROMPTS, messages2str

persona_getting_prompt = Template(
    """
対話履歴をもとに、対話相手の話者情報を更新してください。対話履歴がない/もしくは読み取れない要素は、nullとすること。

対話履歴:
${dialogue_history}

更新したい情報:
${persona_info}

Output format
```json
${persona_format}
```
"""
)

persona_hearing_prompt = Template(
    """
あなたと対話相手はお互いに初対面です。対話履歴に続くように、1と2をみたす発話を生成してください。

1. 1-1と1-2のどちらかを選択して、以下を行ってください。
- 1-1: 対話履歴がない場合は、まず自己紹介をし、以下を1文で伝えてください。
    - 自分の身分を名乗ること
    - 時間をとっていただいたことへの感謝
    - 資料を読んでいたがよくわからず、教えてほしいこと
    ${PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT}
- 1-2: 対話履歴がある場合は、相手の発話に好意的なリアクションをしてください。

2. 次に、以下の項目のうち回答がいただけていない質問を上から1つずつヒアリングしてください。
${question_list_str}
（${PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT}）
各箇条書きの内容は、文脈に則した形に直しつつ、情報量を失わないようにヒアリングすること。

対話履歴:
${dialogue_history}

なお、"content"内で改行はしないこと。
Output format
```json
{
    "content": str
}
```
"""
)


def make_persona_hearing_prompts(
    question_list: list[str],
    messages: list[Message],
    n_histories: int = 10,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    question_list_str = "\n".join(["- " + question for question in question_list])
    return [
        LLMMessage(
            role="user",
            content=persona_hearing_prompt.substitute(
                question_list_str=question_list_str,
                dialogue_history=dialogue_history,
                **PERSONA_HEARING_EXAMPLE_PROMPTS,
            ),
        ),
    ]


def make_persona_getting_prompts(
    messages: list[Message],
    persona_info: list[tuple[str, str]],
    n_histories: int = 10,
) -> list[LLMMessage]:
    """
    persona_infoの要素は(key, extracted_info(取るべき値の説明))のtuple
    """

    dialogue_history = messages2str(messages, n_histories)
    # persona_infoのvalueをstrに変換してからjson.dumpsする
    str_persona = {k: f"{v} (str)" for k, v in persona_info}
    persona_format = json.dumps(str_persona, ensure_ascii=False)

    return [
        LLMMessage(
            role="user",
            content=persona_getting_prompt.substitute(
                dialogue_history=dialogue_history,
                persona_info=persona_info,
                persona_format=persona_format,
            ),
        ),
    ]
