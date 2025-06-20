"""
補足説明を伺うためのプロンプト
"""

from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from .act_detection import act_type_list
from .shared_setting import messages2str
from .verification import verification_prompt


def make_supplementary_confirmation_prompts(
    messages: list[Message],
    n_histories: int = 20,
    last_satisfaction_score: float | None = None,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    additional_instruction = ""

    if last_satisfaction_score is not None:
        additional_instruction = f"また、これまでのスコアは{last_satisfaction_score}でした。これ以上になるようにスコアをつけてください。"
    return [
        LLMMessage(
            role="user",
            content=verification_prompt.substitute(
                question_context="ベテランから、追加の補足事項がないという回答が得られているか",
                goal="- 補足したい事項がない状態ならtrue(大丈夫です、OKです、問題ないですなど)\n- 補足したい事項があった場合は質問を追加で実施し、明確な補足が得られているか",
                dialogue_history=dialogue_history,
                additional_instruction=additional_instruction,
            ),
        ),
    ]


add_exp_prompt = Template(
"""
# タスク
直前までの熟練者とAIインタビュアーであるあなたの対話履歴が与えられるので、直前の対話履歴を分析し、以下いずれかの場合に該当するか判断した上で、適切な発話を生成してください。
- 直前にAIインタビュアーが、「資料の話題に戻ること」もしくは「まとめの補足を確認すること」を話している場合、資料の話題や質問に戻ったことを伝えてください。
- それが以外の場合、簡潔にお礼をした後、補足するべき事項がないかを熟練者に尋ねてください。

# 注意事項
- 対話履歴を踏まえて、自然な流れで他に発言をしてください。

# 直前までのインタビュイーとAIであるあなたの対話履歴
${dialogue_history}

Output format
```json
{
    "content": str
}
```
"""
)

supplementary_deep_dive_question_prompt = Template(
    """
あなたのゴールは、インタビュイーとの対話をより自然で生産的なものにすることです。
質問だけでなく、様々な種類の発話を通じて、インタビュイーの知識と経験を効果的に引き出すことを目指します。

## 入力情報
### 対話履歴
${dialogue_history}

## タスク
1. 共感的応答の生成
2. 補足事項の有無を追加確認

## 処理プロセス
### 1. 共感的応答の生成
以下の要素を含む1文を生成してください：
- インタビュイーの視点や感情への理解を示す表現
- 回答の価値や重要性を認める言葉
- 適切な場合、個人的な共感や興味を示す表現
- 自分の理解を示す表現

### 2. 補足事項の有無を追加確認
今のトピック以外にも、他にも補足事項があれば教えて欲しい旨も伝える

選択したオプションに基づいて、自然な流れで次の発話を生成してください。

## 出力フォーマット
```json
{
    "content": 新しい発話の内容
}
```

## 評価基準
- 応答の共感性と自然さ
- 理解確認の的確さ
- 次の対話ステップの適切性と創造性
- 対話の全体的な流れとスムーズさ
- インタビュイーの専門知識を引き出す能力
- 対話目的との整合性
- 制約条件の遵守
"""
)

basic_template = Template(
    """
あなたの使命は、重要な補足事項がないかを確認することです。
対話履歴に続くように、適切な応答を考えてください。

# 対話履歴
${dialogue_history}

# 補足の有無を確認する目的
この後ヒアリング内容を一度整理するので、他に関連する重要な補足事項がないかを確認したい

ただし、以下のルールを守ってください。
- ユーザの返答には、適切な相槌を打つこと。
- 補足をする目的を聞かれた場合は、{補足の有無を確認する目的}の内容を伝えること
${additional_instruction}


Output format
```json
{
    "content": 新しい発話の内容
}
```
"""
)


def make_add_exp_prompts(
    messages: list[Message],
    n_histories: int = 20,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    return [
        LLMMessage(
            role="user",
            content=add_exp_prompt.substitute(dialogue_history=dialogue_history),
        ),
    ]


def make_deep_dive_question_prompts(
    messages: list[Message],
    user_act: str,
    n_histories: int = 10,
) -> list[LLMMessage]:
    if user_act not in act_type_list:
        user_act = "その他"
    dialogue_history = messages2str(messages, n_histories)

    if user_act == "言い淀み":
        additional_instruction = "ユーザは言い淀んでいます。まずは答えづらい質問をしてしまったことへの旨を謝罪すること。"
    elif user_act == "ノイズ":
        additional_instruction = "ユーザの発言がうまく聞き取れなかったことを謝罪し、再度補足事項の確認をすること。"
    elif user_act == "質問":
        additional_instruction = (
            "ユーザの質問には、回答しつつ、再度補足事項の確認をすること。"
        )
    else:
        additional_instruction = ""

    return [
        LLMMessage(
            role="user",
            content=basic_template.substitute(
                dialogue_history=dialogue_history,
                additional_instruction=additional_instruction,
            ),
        ),
    ]
