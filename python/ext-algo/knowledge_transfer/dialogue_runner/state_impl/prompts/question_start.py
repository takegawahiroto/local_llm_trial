from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from ..prompts.shared_setting import (
    QUESTION_START_EXAMPLE_PROMPTS,
    make_example_prompts,
    messages2str,
)

question_start_checking_prompt = Template(
    """
対話履歴をもとに、相手に質問して良いか否かを判定してください。
- 「質問していいですか」という趣旨の問いかけに対し、同意が得られた場合は、trueを返してください。（はい/大丈夫/いいですよ など）
- 明確な拒否をされている場合のみ、falseを返してください。

対話履歴:
${dialogue_history}

Output format
```json
{
    "is_question_start_allowed": bool
}
```
"""
)

question_start_asking_prompt = Template(
    """
対話履歴に続くように、以下の3つの要素を必ず含めた自然な確認の文章を生成してください：

1. 導入（必須要素）
   - 相手の経験や立場への敬意を示す具体的な言及
   - 相手の発言内容に対する具体的な共感や関心

2. 対話の進め方の説明（必須要素）
   - 「まずは資料に基づいた基礎的な質問をさせていただく」という内容
   - 「その後、実際の開発経験やエピソードについても伺いたい」という内容

3. 確認（必須要素）
   - 質問を始めることへの同意を明確に確認

上記の要素を、1→2→3の順序で自然につなげてください。
作成にあたっては、下記の対話例を参考にしてください。
${QUESTION_START_START_ASKING_EXAMPLE_PROMPT}

注意点:
今回の会話では相手の特定の経験については伺いません。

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

question_resume_asking_prompt = Template(
    """
対話履歴に続くように、具体の質問をしてもいいかの確認を行ってください。
1. 相手の発話に対してリアクションをとってください。
2. 対話履歴を参照し、あなたが知識を得た点をおおまかな内容と共に振り返りながら、前回の対話の機会をもらったお礼を伝えてください。
3. 前回と同様、まずは${topic}について資料ベースで質問させていただき、資料に関する理解が深まったら、開発時の試行錯誤やエピソードなども含めて、${name}さんのご経験も幅広くお伺いできればと思う旨を伝えてください。
4. 自然な流れで、これから${topic}についての質問をしてもいいか、確認を行ってください。（もし事前に質問するなと言われている場合は、うまく説得すること）

${QUESTION_START_RESUME_ASKING_EXAMPLE_PROMPT}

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

question_start_puesuading_prompt = Template(
    """
あなたの使命は、資料についての質問を開始することの同意を得ることです。対話履歴に続くように、具体の質問をしてもいいかの確認を行ってください。
1. 相手が質問を拒んでいる場合は、うまく説得する文を生成してください。
2. その後、資料についての具体の質問を始めていいかを再度確認してください。この時、前の発話と似た表現は避けるように注意すること。

${QUESTION_START_PUESUADING_EXAMPLE_PROMPT}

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


def make_question_start_asking_prompts(
    messages: list[Message],
    topic: str,
    name: str,
    is_twice: bool,
    n_histories: int = 10,
    session_idx: int = 0,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)

    if is_twice:
        return [
            LLMMessage(
                role="user",
                content=question_start_puesuading_prompt.substitute(
                    topic=topic,
                    name=name,
                    dialogue_history=dialogue_history,
                    **make_example_prompts(
                        QUESTION_START_EXAMPLE_PROMPTS, {"topic": topic, "name": name}
                    ),
                ),
            ),
        ]
    else:
        # 初めての対話の場合
        if session_idx == 0:
            instruction = question_start_asking_prompt.substitute(
                topic=topic,
                name=name,
                dialogue_history=dialogue_history,
                **make_example_prompts(
                    QUESTION_START_EXAMPLE_PROMPTS, {"topic": topic, "name": name}
                ),
            )
        # 2回目以降の対話の場合
        else:
            instruction = question_resume_asking_prompt.substitute(
                topic=topic,
                name=name,
                dialogue_history=dialogue_history,
                **make_example_prompts(
                    QUESTION_START_EXAMPLE_PROMPTS, {"topic": topic, "name": name}
                ),
            )

        return [
            LLMMessage(
                role="user",
                content=instruction,
            ),
        ]


def make_question_start_checking_prompts(
    messages: list[Message],
    n_histories: int = 10,
) -> list[LLMMessage]:
    """
    persona_infoの要素は(key, extracted_info(取るべき値の説明))のtuple
    """

    dialogue_history = messages2str(messages, n_histories)

    return [
        LLMMessage(
            role="user",
            content=question_start_checking_prompt.substitute(
                dialogue_history=dialogue_history,
            ),
        ),
    ]
