from string import Template
from typing import Literal

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from .shared_setting import (
    messages2str,
    qa_based_knowhow_format,
    qa_based_knowhow_format_modification,
    qa_based_only_supplemental_format,
    topic_based_knowhow_format,
    topic_based_knowhow_format_definition,
    topic_based_knowhow_format_modification,
)

# 生成ノウハウの修正を受け付けるver
show_knowhow_prompt = Template(
    """
対話履歴に続くように、以下の3点のみを伝えること。下記以外の内容を伝えないように注意してください。
1. 「ありがとう」などの感謝の相槌
2. 「ここまでのお話の内容をまとめた」という事実（具体の内容は伝えない）
3. もし修正や補足をしたい部分があれば教えてほしいこと

対話履歴:
${dialogue_history}

Output format
```json
{
    "content": str
}
```
"""
)

# 生成ノウハウの修正を受け付けないver（次のトピックに遷移したい時）
show_knowhow_prompt_without_modification = Template(
    """
対話履歴に続くように、以下の4点を伝えること。下記以外の内容を伝えないように注意してください。
1. 「ありがとう」などの感謝の相槌
2. 「ここまでのお話の内容をまとめた」という事実（具体の内容は伝えない）

対話履歴:
${dialogue_history}

Output format
```json
{
    "content": str
}
```
"""
)

reshow_knowhow_prompt = Template(
    """
対話履歴に続くように、以下の3点を伝えること。下記以外の内容を伝えないように注意してください。
1. コメントへの感謝
2. 「先ほど提示したノウハウを修正した」という事実（具体的な内容は伝えない）
3. もし修正や補足をしたい部分があれば教えてほしいこと

対話履歴:
${dialogue_history}

Output format
```json
{
    "content": str
}
```
"""
)


reshow_knowhow_prompt_without_modification = Template(
    """
対話履歴に続くように、以下の4点を伝えること。下記以外の内容を伝えないように注意してください。
1. コメントへの感謝の相槌
2. 「先ほど提示したノウハウを修正した」という事実（具体的な内容は伝えない）
3. このトピックについては一旦終了としたいこと
4. 再度感謝の言葉

対話履歴に続くように、要望を受けてノウハウを修正したことを伝えてください。
具体的にどこを修正したかを説明する必要はありません。単にノウハウを修正した事実のみを伝えてください。

対話履歴:
${dialogue_history}

生成の際は以下の事項に注意してください。
- ノウハウの修正リクエストは受け付けないことを暗に示すこと。
- 議題の終了を丁寧に伝えること。

Output format
```json
{
    "content": str
}
```
"""
)


def make_show_knowhow_prompts(
    messages: list[Message],
    n_histories: int = 20,
    is_modification_required: bool = True,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)

    if is_modification_required:
        return [
            LLMMessage(
                role="user",
                content=show_knowhow_prompt.substitute(
                    dialogue_history=dialogue_history,
                ),
            ),
        ]
    else:
        return [
            LLMMessage(
                role="user",
                content=show_knowhow_prompt_without_modification.substitute(
                    dialogue_history=dialogue_history,
                ),
            ),
        ]


def make_reshow_knowhow_prompts(
    messages: list[Message],
    n_histories: int = 20,
    is_modification_required: bool = True,
):
    dialogue_history = messages2str(messages, n_histories)

    if is_modification_required:
        return [
            LLMMessage(
                role="user",
                content=reshow_knowhow_prompt.substitute(
                    dialogue_history=dialogue_history,
                ),
            ),
        ]
    else:
        return [
            LLMMessage(
                role="user",
                content=reshow_knowhow_prompt_without_modification.substitute(
                    dialogue_history=dialogue_history,
                ),
            ),
        ]


topic_based_knowhow_generation_prompt = Template(
    """
あなたの使命は、二人の対話の内容を見て、インタビュイーの発言からノウハウを抽出し、構造化された形式で提示することです。
1. 対話履歴を以下に示します。この文章を何度も読み直し、内容を理解してください。
${dialogue_history}

2. 対話の中で新たに得られたノウハウのみを抽出してください。
・インタビュイーの発言から明らかに推察できる内容のみで構成されている必要があります。
・あなたの質問に対して、インタビュイーが回答を拒否していたり、同意していなかったり、わからないと回答していたりする場合は、質問内容をそのままノウハウに含めることは禁止です。
・事前知識やあなたの意見や感想は含まず、インタビュイーが直接発言した内容から明らかに断定できる内容のみを抽出します。また、相手が答えられないという情報は含まないこと。
・相手の発言から推察される内容（相手の態度、相手の発言の背景、相手の知識レベル）は含まないこと。

3. 保存するべきノウハウについて、以下の階層（レベル）と類型（パターン）を特定してください。
${topic_based_knowhow_format_definition}

3. 以下の JSON 形式でノウハウを提示してください。各フィールドは日本語で記入してください。何も抽出できたノウハウがない場合は、無理に情報を生成しないこと：
```json
${knowhow_format}
```

分析を徹底的に行い、質問は明確かつ簡潔に表現するよう心がけてください。
あなたの目標は、文書作成者との今後の対話の価値を最大化することです。
また、JSON形式での出力は、後続の処理やデータ分析を容易にするためのものです。
各フィールドには適切なデータを入力し、有効なJSONフォーマットを維持してください。
"""
)


qa_based_knowhow_generation_prompt = Template(
    """
あなたの使命は、インタビュアーとインタビュイーとの対話の内容を見て、インタビュイーの発言からノウハウを抽出し、構造化された形式で提示することです。
1. インタビュイーとあなた(AI)の対話履歴と、この対話でメインで聞きたかった質問リストを以下に示します。この文章を何度も読み直し、内容を理解してください。
メインの質問:
${question}

対話履歴:
${dialogue_history}

2. メインの質問それぞれに対する回答、回答の補足事項をノウハウとしてまとめてください
・インタビュイーの持っていた知識のみ抽出します。持っていなかった知識や不明点については省略します。
・インタビュイーの発言から明らかに断定できる内容のみで構成されており、少なくともメインの質問を満たす情報を含むものである必要があります。
・事前知識やあなたの意見や感想は含まず、インタビュイーが直接発言した内容から明らかに断定できる内容のみを抽出します。

3. 2.の内容を以下の様に確認、修正してください。
・である調、体言止めで端的に出力します。
・回答は、具体的で詳細な情報を保ちつつ2,3行程度に収めてください。
・補足事項は、具体的で詳細な情報を保ちつつ2,3行程度に収めてください。
・インタビュイーの持っていた知識から回答または補足事項を得られなかった場合、その質問の回答または補足はnullにしてください。

3. 以下の JSON 形式でノウハウを提示してください。各フィールドは日本語で記入してください：
```json
${knowhow_format}
```

分析を徹底的に行い、質問は明確かつ簡潔に表現するよう心がけてください。
あなたの目標は、文書作成者との今後の対話の価値を最大化することです。
また、JSON形式での出力は、後続の処理やデータ分析を容易にするためのものです。
各フィールドには適切なデータを入力し、有効なJSONフォーマットを維持してください。
"""
)

qa_based_only_supplemental_generation_format = Template(
    """
あなたの使命は、インタビュアーとインタビュイーとの対話の内容を見て、インタビュイーの発言からノウハウを抽出し、構造化された形式で提示することです。
1. インタビュイーとあなた(AI)の対話履歴を以下に示します。この文章を何度も読み直し、内容を理解してください。
対話履歴:
${dialogue_history}

2. 対話から読み取れる重要な補足事項を抽出してください
・事前知識やあなたの意見や感想は含まず、インタビュイーが直接発言した内容から明らかに推察できる内容のみを抽出します。

3. 抽出した内容を以下の様に確認、修正してください。
・である調、体言止めで端的に出力します。
・一つにまとめられる「補足の内容」は一つにまとめます。
・まとめられた補足事項は具体的かつ詳細な情報を保ちながらそれぞれ2,3行程度にまとめてください。

4. 以下の JSON 形式でノウハウを提示してください。各フィールドは日本語で記入してください：
```json
${knowhow_format}
```

分析を徹底的に行い、質問は明確かつ簡潔に表現するよう心がけてください。
あなたの目標は、文書作成者との今後の対話の価値を最大化することです。
また、JSON形式での出力は、後続の処理やデータ分析を容易にするためのものです。
各フィールドには適切なデータを入力し、有効なJSONフォーマットを維持してください。
"""
)


knowhow_modification_prompt = Template(
    """
以下は、インタビュイーとの会話から、AI Agentであるあなたが抽出したノウハウである。
# ノウハウ
${knowhow_str}

# 修正ポイント
上記に対して、インタビュイーが以下のようなコメントをしています：
${dialogue_history}

# 指令
1. インタビュイーのフィードバックに基づいて、以下の点を明確にしてください：
   a) 具体的な修正点
   b) 追加すべき情報
   c) 削除すべき情報
   d) フィードバックの意図や背景

2. 次に、手順1で特定した修正点に基づいて、ノウハウの修正案を検討してください。
・である調、体言止めで端的に出力します。
・変更不要なノウハウはそのまま保ちながら、必要な修正や追加がされた補足の文章を再構成します。
・修正された状態の最終的なノウハウ全てを生成すること。
・「補足の内容」はそのまま保持します。ただし、「補足の内容」が存在しない場合は省略すること。
・回答が得られていない回答も保持すること

3. 以下の JSON 形式で、検討したノウハウの修正案を提示してください。
各フィールドは日本語で記入してください：
```json
${knowhow_format_modification}
```

4. 生成したノウハウがインタビュイーのフィードバックを適切に反映しているか、最終確認してください。
5. 修正ポイントの説明フィールドに、行った修正の概要と理由を簡潔に記述してください。

# 注意点
JSON形式での出力は、後続の処理やデータ分析を容易にするためのものです。
各フィールドには適切なデータを入力し、有効なJSONフォーマットを維持してください。
"""
)


def make_knowhow_generation_prompts(
    messages: list[Message],
    question_contents: list[str],
    n_histories: int = 20,
    knowhow_format: Literal["qa", "topic", "supplemental"] = "qa",
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)

    question_str = "".join(
        [f"質問 {i+1}: {x}\n" for i, x in enumerate(question_contents)]
    )
    if knowhow_format == "qa":
        instruction = qa_based_knowhow_generation_prompt.substitute(
            dialogue_history=dialogue_history,
            knowhow_format=qa_based_knowhow_format,
            question=question_str,
        )
    elif knowhow_format == "topic":
        instruction = topic_based_knowhow_generation_prompt.substitute(
            dialogue_history=dialogue_history,
            knowhow_format=topic_based_knowhow_format,
            topic_based_knowhow_format_definition=topic_based_knowhow_format_definition,
        )
    # 補足フェーズで情報が追加された場合のみ使用
    elif knowhow_format == "supplemental":
        instruction = qa_based_only_supplemental_generation_format.substitute(
            dialogue_history=dialogue_history,
            knowhow_format=qa_based_only_supplemental_format,
        )
    else:
        raise ValueError(
            f"knowhow_format must be 'qa' or 'topic', but got {knowhow_format}"
        )

    return [
        LLMMessage(
            role="user",
            content=instruction,
        ),
    ]


def make_knowhow_modification_prompts(
    messages: list[Message],
    knowhow_str: str,
    n_histories: int = 20,
    knowhow_format: Literal["qa", "topic"] = "qa",
) -> list[LLMMessage]:

    dialogue_history = messages2str(messages, n_histories)

    if knowhow_format == "qa":
        knowhow_format_modification_str = qa_based_knowhow_format_modification
    elif knowhow_format == "topic":
        knowhow_format_modification_str = topic_based_knowhow_format_modification
    else:
        raise ValueError(
            f"knowhow_format must be 'qa' or 'topic', but got {knowhow_format}"
        )

    return [
        LLMMessage(
            role="user",
            content=knowhow_modification_prompt.substitute(
                dialogue_history=dialogue_history,
                knowhow_str=knowhow_str,
                knowhow_format_modification=knowhow_format_modification_str,
            ),
        ),
    ]


verification_prompt = Template(
    """
インタビュイーとAI（インタビュアー）との直近の対話を分析し、AIが提示した情報に対するインタビュイーの反応を評価してください。

# 評価基準
- is_satisfied: bool
  - true: インタビュイーが追加や修正を求めていない場合
  - false: インタビュイーが追加情報や修正を求めている場合

# 対話履歴
${dialogue_history}

# 判断のポイント
1. インタビュイーの発言に以下のような内容が含まれているか確認:
   - 追加情報の要求
   - 修正や訂正の指摘
   - 不足している情報の指摘
   - 具体的な補足説明
   - インタビュイーの発言に対する認識の齟齬
2. 以下の場合は、追加や修正を求めていないと判断する（is_satisfied: true）:
   - インタビュイーの発言が単なる同意や承認（「はい」「大丈夫です」「OK」など）のみの場合
   - インタビュイーが新しい話題や関連性の低い情報を提供している場合
3. 以下の場合は、追加や修正を求めていると判断する（is_satisfied: false）:
   - インタビュイーが提示されたノウハウに直接関連する新しい情報や視点を提供している場合
   - インタビュイーが提示されたノウハウの一部に対して、不足や誤り、不要な情報を指摘している場合

# Output format
```json
{{
    "is_satisfied": bool,
    "reasoning": str
}}

reasoningには、判断の根拠となるインタビュイーの発言や態度を具体的に記述してください。
"""
)


def make_knowhow_confirmation_prompts(
    messages: list[Message],
    n_histories: int = 2,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)

    return [
        LLMMessage(
            role="user",
            content=verification_prompt.substitute(
                dialogue_history=dialogue_history,
            ),
        ),
    ]
