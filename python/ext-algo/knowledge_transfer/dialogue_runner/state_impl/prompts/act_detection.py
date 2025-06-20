"""
対話行為特定用プロンプト
"""

from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from ..prompts.shared_setting import messages2str

act_type_list = [
    "回答",
    "質問",
    "回答拒否",
    "言い淀み",
    "ノイズ",
    "その他",
]
act_type_definition = [
    "質問に対して応答があった場合。はい/いいえといった単純な回答も含む",
    "質問が返ってきた場合",
    "質問に回答すること自体を明確に拒否している場合(答えられない、わからないなど）。回答拒否の文脈でなく、質問を否定する意味で「いいえ」「No」と答えた場合は「回答」に判定する",
    "明らかに回答に悩んでいて、質問への回答が全く得られていない状態",
    "音声認識ノイズにより、ほとんど回答が得られていない場合",
    "その他",
]
act_type_str_1 = "\n".join(
    [
        f"- {act_type_list[i]}: {act_type_definition[i]}"
        for i in range(len(act_type_list))
    ]
)
act_type_str_2 = "/".join([f"{act_type}" for act_type in act_type_list])

act_detection_prompt = Template(
    """
対話履歴を見て、相手の直前の発話の行為を、以下のいずれかに判定してください
${act_type_str_1}

相手（熟練社員）の対話履歴は音声認識された文字列であるため、「えー」「あー」などのフィラーが含まれることがあります。
フィラー自体を判定に影響させず、発話の実質的な内容に基づいて判定を行ってください。
単にフィラーが多いからといって「言い淀み」や「ノイズ」と判定せず、実際の発話内容を重視して判定を行ってください。

対話履歴:
${dialogue_history}

Output format
```json
{
    "content": str（${act_type_str_2}）,
    "reason": str
}
```
"""
)


def make_act_detection_prompts(
    messages: list[Message],
    n_histories=2,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    return [
        LLMMessage(
            role="user",
            content=act_detection_prompt.substitute(
                dialogue_history=dialogue_history,
                act_type_str_1=act_type_str_1,
                act_type_str_2=act_type_str_2,
            ),
        ),
    ]


# answer_attitudeの判定
answer_attitude_prompt = Template(
    """
対話履歴を見て、AIの発話に対する相手（インタビュイー）の回答態度を判定してください。

# 対話履歴
${dialogue_history}

# 判定の観点
- agree: AIの考えている内容や質問の前提が熟練者と概ね一致している
- disagree: AIの考えている内容や質問の前提と熟練者の意見が大きく異なる
- neutral: 明確な同意/不同意を示していない、または部分的に同意している

# 判定理由
回答の根拠となる対話履歴の該当部分を引用し、なぜその判定になったのかを簡潔に説明してください。

# Output format
```json
{
    "answer_attitude": "agree" | "disagree" | "neutral",
    "reason": str
}
```
"""
)


def make_answer_attitude_prompts(
    messages: list[Message],
    n_histories: int = 2,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    return [
        LLMMessage(
            role="user",
            content=answer_attitude_prompt.substitute(
                dialogue_history=dialogue_history
            ),
        ),
    ]


# side_storyの判定
side_story_prompt = Template(
    """
対話履歴を見て、AIの発話に対して、相手（インタビュイー）が別の話題を話したがっているかを理由(reason)とともに判定(is_side_story)していください。
判定する際に、どのような別の話題(topic)を話したがっているかも合わせて出力してください。

# 対話履歴
${dialogue_history}

# 判定の観点

## true: 明確に相手が別の話題を話したいと考えている、と判断できる
- 相手の発話の中で、「〜について話して良いですか」と明確に別の話題を提案をしている
- 相手の発話の中で、「〜よりも、〜が重要です」といった、他の話題が重要であることを示唆している
- 相手の発話が、質問に直接回答しておらず、「3つの観点から説明してもいいですか？」「前提から話してもいいですか？」「まずは、通常のケースから話しますね。」のような、回答の仕方を提示するものである

## false: trueではない全ての場合
- trueと判断する場合以外は全て、falseと判定する

# 判定理由
- trueと明確に判断できる時のみ、trueと判定してください。trueかfalseで判断に悩む際は、falseと判定してください。
- 回答の根拠となる対話履歴の該当部分を引用し、なぜその判定になったのかの理由(reason)を簡潔に説明してください。
- 相手が別の話題を話したがっていると判断できる場合、その別の話題(topic)を簡潔にまとめてください。

# Output format
```json
{
    "is_side_story": bool,
    "reason": str,
    "topic": str,
}
```
"""
)

def make_side_story_prompts(
    messages: list[Message],
    n_histories: int = 2,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    return [
        LLMMessage(
            role="user",
            content=side_story_prompt.substitute(dialogue_history=dialogue_history),
        ),
    ]