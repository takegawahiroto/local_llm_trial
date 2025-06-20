from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from .shared_setting import messages2str

verification_prompt = Template(
    """
インタビュイーとAIとの直近の対話を通して、質問の回答が十分得られているかを判定してください。
この時、インタビュイーの回答だけでなく、AIの追加質問も踏まえて、十分な情報が対話で登場したかどうかを判定してください。
例えば、AIの追加質問に十分な回答仮説が含まれている場合は、インタビュイーの回答がYes/Noのみであっても、回答仮説分の情報が得られたと考えて良いです。

# 対話履歴
${dialogue_history}

# 質問情報
${question_context}

# 基準
${goal}

# 判定の観点とスコアの目安 (=satisfaction_score)
- 基準を全く満たしていない (0点)
- 基準の半分程度を満たしている (1点)
- 基準の6〜7割程度を満たしている (2点)
- 基準の大部分を満たしている (3点)
- 基準を完全に満たしている (4点)

reasoningには、その理由を記載してください。
${additional_instruction}

また、自分の質問に対しての相手の回答のスタンスも記載し、{answer_attitude}に出力してください。
- agree: AIの考えている内容が熟練者と概ね一致している
- disagree: AIの考えている内容と熟練者の意見が大きく異なる

# Output format
```json
{{
    "satisfaction_score": int,
    "reason": str,
    "answer_attitude": str
}}
```
"""
)


def make_verification_prompts(
    goal_list: list[str],
    messages: list[Message],
    question_context: str,
    n_histories: int = 10,
    last_satisfaction_score: int | None = None,
) -> list[LLMMessage]:
    """インタビュイーとインタビュアーとの直近の対話を見て、現在の質問への回答が十分なされているか判定"""
    goal_str = "\n".join("- " + goal for goal in goal_list)
    dialogue_history = messages2str(messages, n_histories)
    additional_instruction = ""

    if last_satisfaction_score is not None:
        additional_instruction = f"また、直前のスコアは{last_satisfaction_score}でした。必ずこれ以上のスコアをつけてください。一度に2点以上加点することも可能ですが、情報量が増えていない場合は加点せず、{last_satisfaction_score}をつけてください。"

    user_message = verification_prompt.substitute(
        goal=goal_str,
        dialogue_history=dialogue_history,
        question_context=question_context,
        additional_instruction=additional_instruction,
    )
    return [
        LLMMessage(
            role="user",
            content=user_message,
        ),
    ]
