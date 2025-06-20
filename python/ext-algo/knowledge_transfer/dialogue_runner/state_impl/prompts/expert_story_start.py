from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from .shared_setting import (
    EXPERT_STORY_START_EXAMPLE_PROMPTS,
    make_example_prompts,
    messages2str,
)

expert_story_start_checking_prompt = Template(
    """
対話履歴をもとに、相手に経験談を話してもらえるか否かを判定してください。
- 「経験談を伺ってもよろしいでしょうか」という趣旨の問いかけに対し、同意が得られた場合は、trueを返してください。（はい/大丈夫/いいですよ など）
- 明確な拒否をされている場合のみ、falseを返してください。
- 相手の発話が不明瞭で判断ができない場合は、nullを返してください。
- また、reasonにその判断根拠を記載してください。

# 対話履歴:
${dialogue_history}

# Output format
以下のJSON形式で出力してください。
```json
{
    "is_expert_story_start_allowed": bool | null,
    "reason": str
}
```
"""
)

expert_story_start_asking_prompt = Template(
    """
対話履歴に続くように、以下の要素を含めた自然な確認の文章を生成してください：

1. これまでの質疑応答への感謝（必須要素）
   - 資料についての質問に丁寧に答えていただいたことへの感謝

2. 経験談を伺いたい意図の説明（必須要素）
   - より実践的な理解を深めるために、${topic}に関する${name}さんの実際の開発経験やエピソードを伺いたい旨

3. 確認（必須要素）
   - もう少しお時間を頂戴できるかどうかを確認し、経験談を伺うことへの許可を得る
       - 例）「もう少しだけお時間をいただいてもよろしいでしょうか」「もう少しだけお話を伺わせていただけますでしょうか」

上記の要素を自然な流れで組み合わせてください。
作成にあたっては、下記の対話例を参考にしてください。
${EXPERT_STORY_START_EXAMPLE_PROMPT}

# 対話履歴:
${dialogue_history}

# Output format
以下のJSON形式で出力してください。
```json
{
    "content": str
}
```

なお、"content"内で改行はしないこと。
```
"""
)


def make_expert_story_start_checking_prompts(
    messages: list[Message],
    n_histories: int = 10,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)

    return [
        LLMMessage(
            role="user",
            content=expert_story_start_checking_prompt.substitute(
                dialogue_history=dialogue_history,
            ),
        ),
    ]


def make_expert_story_start_asking_prompts(
    messages: list[Message],
    topic: str,
    name: str,
    n_histories: int = 10,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    instruction = expert_story_start_asking_prompt.substitute(
        topic=topic,
        name=name,
        dialogue_history=dialogue_history,
        **make_example_prompts(
            EXPERT_STORY_START_EXAMPLE_PROMPTS, {"topic": topic, "name": name}
        ),
    )

    return [
        LLMMessage(
            role="user",
            content=instruction,
        ),
    ]
