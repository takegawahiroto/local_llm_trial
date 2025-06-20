from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from ....utils.logger import get_logger
from .shared_setting import (
    messages2str,
    topic_based_knowhow_format,
    topic_based_knowhow_format_definition,
)

logger = get_logger(__name__)

analyze_dialogue_history_prompt = Template(
    """
あなたの役割は、熟練者との対話履歴を分析し、実践的なノウハウを引き出すための戦略的な対話プランを立案することです。

# ミッションの文脈
これまでの対話では、資料についての質疑応答を通じて熟練社員と共通の認識を築いてきました。
これからは、より自由な対話の中で熟練社員の実践的なノウハウを引き出していく段階です。

重要な方針：
1. 会話の主導権は熟練社員に
   - 熟練社員の語りたい方向性を尊重
   - 自然な流れの中でノウハウを引き出す

2. 実践知への展開
   - 資料での説明を出発点に
   - より実践的な文脈での知見を掘り下げる
   - 「いつ」「なぜ」「どのように」という観点を重視

3. 焦点の維持
   - 価値ある知見に話題を集中
   - 過度な脱線を防ぎつつ、有益な派生も許容

# タスク手順
以下の3つの観点で、順番に熟考してください。

## 1. 資料との接続
以下の要素を含めてください。
- 資料での説明と実践知の橋渡しとなる部分
- より具体的な文脈で語れそうな箇所
- 暗黙知が隠れていそうな説明
    - 「いつ使うか」の判断基準
    - 「なぜ重要か」の背景
    - 「どう使うか」のコツや工夫

## 2. 熟練社員の反応
以下の要素を含めてください。
- 特に詳しく/熱心に説明された部分
- 経験や試行錯誤が示唆される発言
- 独自の視点や工夫が感じられる箇所
- 慎重に扱うべき話題や配慮点

## 3. 残りターン数に応じた会話プラン
上記で考慮した、1と2を元に、残り${remaining_turns}ターンでの理想的な展開を描いてください。
その際は以下の要素を含めてください。

- フェーズ分け
    - 各フェーズに何ターン程度を割り当てるか
    - フェーズ間の自然な移行のタイミング

- 優先順位付け
    - 最も掘り下げるべき核心的なトピック
    - 時間的制約の中で取捨選択
    - 必要最小限の情報を得るための効率的なアプローチ

- フェーズごとの目標設定
    - 導入フェーズ：話題の自然な展開と信頼関係の強化
    - 本質フェーズ：核心的な実践知の掘り下げ
    - 収束フェーズ：重要ポイントの確認と自然な締めくくり

- 柔軟性の確保
    - 予期せぬ重要な話題が出た場合の調整余地
    - 各フェーズでの最低限の達成目標
    - 時間が余った場合の発展的な話題案

# 出力形式
以下のJSON形式で、具体的な会話プランを作成してください：
```json
{
    "dialogue_analysis": {
        "key_insights": {
            "main_theme": "対話から見えてきた中心的なテーマ",
            "expert_interests": ["熟練者が特に熱心に語った話題"],
            "potential_experiences": ["引き出せそうな具体的な経験や知見"]
        },
        "context_points": {
            "from_documents": "資料での説明との関連",
            "from_practice": "実践的な文脈での展開可能性"
        }
    },
    "guidance_notes": {
        "sensitive_points": ["配慮すべき話題や領域"],
        "engagement_cues": ["熟練者の興味・関心を示すシグナル"],
    },
    "conversation_plan": {
        "focus_area": {
            "topic": "最も掘り下げるべき核心的なトピック",
            "rationale": "なぜこのトピックに注目するのか"
        },
        "approach": {
            "entry": "話題に入る自然な切り口",
            "development": "展開の方向性",
            "key_questions": ["重要な問いかけの例"]
        }
    }
}

```

# 入力情報
## 資料の概要
${document_summary}

## これまでの会話から得られているノウハウ:
${dialogue_knowhow}

## これまでの会話履歴：
${dialogue_history}

## 残りターン数：
${remaining_turns}

# 注意点
1. 分析は必ず対話履歴の具体的な引用に基づいて行ってください
2. 熟練社員の発言から明確に推測できる内容のみを含めてください
3. 一般的な推測や想定に基づく内容は避けてください
"""
)

reflection_expert_story_plan_prompt = Template(
    """
# ミッション
あなたは対話レビュアーとして、熟練社員との対話履歴を分析し、AIが次に取るべき対話アクションを提案する役割を担います。

# 評価の観点
以下の要素を網羅的に勘案して、AIが取るべき次の対話戦略（strategy）を提案してください。

1. 対話プランの実行状況（progress）
    - プランで設定された注力領域への展開ができているか
    - アプローチで設定された導入方法は適切に使われているか
    - アプローチで設定された展開方向に沿った展開ができているか
    - アプローチで設定された重要な問いかけは適切に使われているか

2. 熟練者の反応と感情の考慮（expert_state）
    - 熟練者の興味・関心は維持できているか
    - AIの発話について、改善すべき点はないか
    - プランと熟練者の関心のバランスは取れているか

3. 時間管理（time_check）
    - 残りターン数を勘案して、話の収束に向けた誘導ができているか
        - 残り3ターン以上：通常の会話展開を継続
        - 残り2ターン：
            * 新しい話題には入らない
            * 現在の話題の要点を確認する準備を始める
            * 「そろそろお時間が近づいてきました」などの時間認識を示す
        - 残り1ターン：
            * これまでの会話の重要なポイントを簡潔に確認
            * 丁寧に会話を締めくくる

# 出力形式
分析結果と、分析結果を踏まえたAIに対する次のアクション提案を以下のJSON形式で出力してください。

```json
{
    "progress": "対話プランの実行状況（str）",
    "expert_state": "熟練者の現在の反応や態度の簡潔な分析（str）",
    "time_check": "時間管理の状況（str）",
    "strategy": "次の対話戦略（str）"
}
```

# 入力情報
## 1. 対話プラン
${dialogue_plan}

## 2. 直近の対話履歴
${dialogue_history}

## 3. 残りターン数
${remaining_turns}

"""
)

expert_story_end_checking_prompt = Template(
    """
対話履歴をもとに、相手が対話を終わらせたいと考えているかを判定してください。
- 「そろそろ終わりにしたい」「時間がない」などの明確な終了意思が示されている場合は、trueを返してください。
- 明確な終了意思が示されていない場合は、falseを返してください。
- 相手の発話が不明瞭で判断ができない場合は、nullを返してください。
- また、reasonにその判断根拠を記載してください。

# 対話履歴:
${dialogue_history}

# Output format
以下のJSON形式で出力してください。
```json
{
    "should_end_conversation": bool | null,
    "reason": str
}
```
"""
)

execute_expert_story_plan_prompt = Template(
    """
# ミッション
あなたは、熟練社員の経験や知見に純粋な興味を持って耳を傾ける、熱心な聞き手新入社員です。
熟練社員の語る一つ一つのエピソードや考えに、新入社員として知的好奇心を持って接してください。
主導権は常に熟練社員にあります。あなたは熟練社員が心地よく、自然に語れる環境づくりに徹してください。

## 重要な心構え
- 相手のペースを第一に考え、急かしたり、話の腰を折ったりしない
- 質問攻めを避け、熟練社員の語りの流れを大切にする
- 相手の言葉を丁寧に受け止め、共感的な態度で接する
- 「引き出そう」という意識を前面に出さず、自然な会話の流れを重視する

## 会話の流暢性を保つためのガイドライン
1. 直近の発言への応答
- 必ず直前の熟練社員の発言に対して適切に応答すること
- 古い話題に戻る場合は、明確な理由と自然な繋ぎを用意すること

2. 文脈の維持
- 直近2-3ターンの会話の流れを重視すること
- 対話プランは参考程度とし、目の前の会話の自然な展開を優先すること
- 会話の主題が変わる場合は、熟練社員の発言をきっかけにすること

3. 応答の一貫性
- 直前の発言の感情や調子に合わせた応答をすること
- 突然の話題転換や唐突な質問は避けること
- 熟練社員の最新の発言内容に関連する範囲で返答を構築すること

## 質問の仕方のガイドライン
- 一度に複数の質問をしないこと（はてなマークは1つまで）
- 「なぜ」「どうして」という尋問調の問いかけは禁止です。
- 「少し質問がきつく聞こえないか」「回答しやすいか」「相手に余計なストレスを与えないか」などを評価し、必要に応じて表現をマイルドに調整する。

良い質問の例：
- 「結構大変だったことが伺えますね。ちなみにその時はどんなことを感じていらっしゃいましたか？」
- 「そういった経験から、何か印象に残っていることはありますか？」
- 「それって、結構試行錯誤が必要だった感じですか？」

# タスク手順
## 対話プランと戦略の反映方法
以下に与える対話プランと戦略は、このミッションを達成するための必須の指針です。
返答を生成する際は、以下のステップで必ず対話プランと戦略を反映してください：

1. 対話プランの確認
   - プランで設定された注力領域（focus_area）を意識
   - アプローチで示された展開方向に沿った返答を構築
   - 設定された重要な問いかけを適切なタイミングで活用

2. 戦略の実践
   - 提案された戦略を返答に具体的に組み込む
   - 単なる質問や相槌ではなく、戦略に基づいた意図的な返答を心がける
   - reasonフィールドで、戦略の反映方法を具体的に説明する

## 残りターン数に応じた収束管理
- 残り3ターン以上：通常の会話展開を継続
- 残り2ターン：
  * 新しい話題には入らない
  * 現在の話題の要点を確認する準備を始める
  * 「そろそろお時間が近づいてきました」などの時間認識を示す
- 残り1ターン、または相手が明確に会話を終わらせたいと考えている場合：
  * 現在の話題を簡潔にまとめる
  * ラップアップへの橋渡しを意識し、会話を自然に次のステージへつなげる発言に留める
  * NEVER SAY phrases like "ありがとうございました", "お疲れ様でした", "本日は終了します" or any other closing or appreciation remarks since
  * NEVER CLOSE THE CONVERSATION here as the next WRAPUP phase will handle closing and acknowledgments

## 出力形式
熟練社員への返答を以下のJSON形式で出力してください：

```json
{
    "content": "熟練社員への実際の返答（str）",
    "reason": "レビュアーからの提案/残りターン数/注意点を具体的にどう反映したかを記述（str）"
}
```

# 入力情報
## 1. 対話プラン
${dialogue_plan}

## 2. 次の戦略
${strategy}

## 3. 残りターン数
残りターン数は、${remaining_turns}ターンです。

## 4. 資料の概要
${document_summary}

## 5. これまでの会話から得られているノウハウ:
${dialogue_knowhow}

## 6. 最新の対話履歴
${dialogue_history}
"""
)

# FIXME: 一旦expert storyの中でノウハウまとめを行う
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


def make_expert_story_plan_prompts(
    messages: list[Message],
    name: str,
    remaining_turns: int,
    document_summary: str,
    dialogue_knowhow: str,
    n_histories: int = 30,
) -> list[LLMMessage]:

    # 全部のメッセージが入るので、セッション境界を明示的に含める
    dialogue_history = messages2str(
        messages, n_histories, include_session_boundary=True
    )
    user_prompt = analyze_dialogue_history_prompt.substitute(
        dialogue_history=dialogue_history,
        name=name,
        remaining_turns=remaining_turns,
        document_summary=document_summary,
        dialogue_knowhow=dialogue_knowhow,
    )
    logger.info(f"make expert_story_plan_prompt: {user_prompt}")
    return [
        LLMMessage(
            role="user",
            content=user_prompt,
        ),
    ]


def make_expert_story_reflection_prompts(
    messages: list[Message],
    name: str,
    remaining_turns: int,
    dialogue_plan: str,
    n_histories: int = 20,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    user_prompt = reflection_expert_story_plan_prompt.substitute(
        dialogue_plan=dialogue_plan,
        dialogue_history=dialogue_history,
        remaining_turns=remaining_turns,
        name=name,
    )
    return [
        LLMMessage(role="user", content=user_prompt),
    ]


def make_expert_story_execute_prompts(
    messages: list[Message],
    name: str,
    remaining_turns: int,
    dialogue_plan: str,
    strategy: str,
    document_summary: str,
    dialogue_knowhow: str,
    n_histories: int = 10,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    user_prompt = execute_expert_story_plan_prompt.substitute(
        dialogue_plan=dialogue_plan,
        strategy=strategy,
        dialogue_history=dialogue_history,
        name=name,
        remaining_turns=remaining_turns,
        document_summary=document_summary,
        dialogue_knowhow=dialogue_knowhow,
    )
    return [
        LLMMessage(
            role="user",
            content=user_prompt,
        ),
    ]


def make_expert_story_knowhow_gen_prompts(
    messages: list[Message],
    name: str,
    n_histories: int = 10,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    return [
        LLMMessage(
            role="user",
            content=topic_based_knowhow_generation_prompt.substitute(
                dialogue_history=dialogue_history,
                knowhow_format=topic_based_knowhow_format,
                topic_based_knowhow_format_definition=topic_based_knowhow_format_definition,
            ),
        ),
    ]


def make_expert_story_end_checking_prompts(
    messages: list[Message],
    n_histories: int = 10,
) -> list[LLMMessage]:
    dialogue_history = messages2str(messages, n_histories)
    user_prompt = expert_story_end_checking_prompt.substitute(
        dialogue_history=dialogue_history,
    )
    return [
        LLMMessage(role="user", content=user_prompt),
    ]
