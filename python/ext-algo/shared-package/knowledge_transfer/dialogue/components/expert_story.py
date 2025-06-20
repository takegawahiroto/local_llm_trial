from string import Template
from typing import Literal

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.components.knowhow_gen import (
    qa_based_knowhow_format,
    qa_based_knowhow_generation_prompt,
    topic_based_knowhow_format,
    topic_based_knowhow_format_definition,
    topic_based_knowhow_generation_prompt,
)
from knowledge_transfer.dialogue.shared_setting import (
    EPISODE_CONVERSATION_GUIDELINE,
    EPISODE_REFLECTION_GUIDELINE,
    EPISODE_RESPONSE_GUIDELINE,
    messages2str,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)

# 複数ターンで戦略的な対話を実現するPMLモジュールのコードがあったため、analyze_dialogue_history_promptは簡易検証版になります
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

# 入力情報
## これまでの会話履歴：
${dialogue_history}

## 残りターン数：
${remaining_turns}

# タスク手順
以下の3つの観点で、順番に熟考してください。

## 1. 資料との関連性を分析する
以下の要素を特定し、分析してください：
- 資料での説明と実践知の橋渡しとなる部分を見つけ出す
- より具体的な文脈で展開できる箇所を特定する
- 暗黙知が隠れていそうな説明を抽出する
    - 「いつ使うか」の判断基準を見出す
    - 「なぜ重要か」の背景を理解する
    - 「どう使うか」のコツや工夫を抽出する

## 2. 熟練社員の反応を分析する
対話履歴から以下の要素を抽出し、整理してください：
- 特に詳しく/熱心に説明された部分を特定する
- 経験や試行錯誤が示唆される発言を収集する
- 独自の視点や工夫が感じられる箇所をまとめる
- 慎重に扱うべき話題や配慮点を把握する

## 3. 残りターン数に応じた会話プランを立案する
上記1と2の分析結果を踏まえて：
1. 残り${remaining_turns}ターンでの理想的な展開を設計する
2. 各ターンでの具体的な対話目標を設定する
3. 優先的に掘り下げるべきトピックを選定する

それでは、以下に具体的な会話プランを生成してください。
"""
)

# エピソードステージにおけるAI発話のリフレクション（簡易検証版）
reflection_expert_story_plan_prompt = Template(
    """
# ミッション
あなたは対話レビュアーとして、熟練社員との対話履歴を分析し、AIが次に取るべき対話アクションを提案する役割を担います。

# 入力情報
## 1. 対話プラン
${dialogue_plan}

## 2. 直近の対話履歴
${dialogue_history}

## 3. 残りターン数
${remaining_turns}

# 評価の観点
以下の要素を網羅的に勘案して、AIが取るべき次の対話戦略（strategy）を提案してください。
${episode_reflection_guideline}

# 出力結果
分析結果と、分析結果を踏まえたAIに対する次のアクション提案を以下のJSON形式で出力してください。

```json
{
    "progress": "対話プランの実行状況（str）",
    "expert_state": "熟練者の現在の反応や態度の簡潔な分析（str）",
    "time_check": "時間管理の状況（str）",
    "strategy": "次の対話戦略（str）"
}
```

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

# エピソードステージにおけるAI発話の実行（簡易検証版）
execute_expert_story_plan_prompt = Template(
    """
# ミッション
あなたは、熟練社員の経験や知見に純粋な興味を持って耳を傾ける、熱心な聞き手新入社員です。
熟練社員の語る一つ一つのエピソードや考えに、新入社員として知的好奇心を持って接してください。
主導権は常に熟練社員にあります。あなたは熟練社員が心地よく、自然に語れる環境づくりに徹してください。
そのために、下記に与える入力情報をフル活用してください。

# 入力情報
## 1. 対話のレビュアーからの提案
以下に与える対話プランと戦略は、このミッションを達成するための必須の指針です。
返答を生成する際は、以下のステップで必ず対話プランと戦略を反映してください：

1. 対話プランの確認
   - プランで設定された注力領域（focus_area）を意識
   - アプローチで示された展開方向に沿った返答を構築
   - 設定された重要な問いかけを適切なタイミングで活用

2. 戦略の実践
   - 提案された戦略を返答に具体的に組み込む
   - 単なる質問や相槌ではなく、戦略に基づいた意図的な返答を心がける

### 対話プラン
${dialogue_plan}

### プランを踏まえた次の戦略
${strategy}

## 2. 残りターン数
残りターン数は、${remaining_turns}ターンです。

※ 残りターン数、または相手の意思に応じた収束管理
- 残り3ターン以上：通常の会話展開を継続
- 残り2ターン：
  * 新しい話題には入らない
  * 現在の話題の要点を確認する準備を始める
  * 「そろそろお時間が近づいてきました」などの時間認識を示す
- 残り1ターン、または相手が明確に会話を終わらせたいと考えている場合：
  * 現在の話題を簡潔にまとめる
  * 「本日はここまでとさせていただきたいと思います」など、次のラップアップセクションへの橋渡しを行う
  * 振り返りや、感謝の言葉はここでは不要です。次のラップアップセクションに委ねること

## 3. 最新の対話履歴：
以下は直近の対話履歴です。
特に最後の発言に対する自然な応答をしてください。
${dialogue_history}

# 注意点
以下に列挙する注意点に沿って発話ができているかどうかを必ずチェックしてください。

## 重要な心構え
- 相手のペースを第一に考え、急かしたり、話の腰を折ったりしない
- 質問攻めを避け、熟練社員の語りの流れを大切にする
- 相手の言葉を丁寧に受け止め、共感的な態度で接する
- 「引き出そう」という意識を前面に出さず、自然な会話の流れを重視する

## 会話の流暢性を保つためのガイドライン
${conversation_guideline}

## 質問の仕方のガイドライン
${question_guideline}

# 出力形式
それでは、熟練社員への返答を以下のJSON形式で出力してください：

```json
{
    "content": "熟練社員への実際の返答（str）",
    "reason": "レビュアーからの提案/残りターン数/注意点を具体的にどう反映したかを記述（str）"
}
```
"""
)


N_TURNS_EXPERT_STORY = 3


class ExpertStory(BaseComponent):
    def __init__(
        self,
        model_name: str,
        session_idx: int,
        knowhow_format: Literal["topic_based", "qa_based"],
    ):
        super().__init__()
        self.model_name = model_name
        self.session_idx = session_idx
        self.knowhow_format = knowhow_format
        self.expert_story_plan = {}
        self.remaining_turns = None

    def _generate_response(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt,
        reviewer_prompt,
        dialogue_info,
    ):
        if self.remaining_turns is None:
            self.remaining_turns = N_TURNS_EXPERT_STORY
        elif self.remaining_turns > 0:
            self.remaining_turns -= 1
        else:
            raise ValueError("remaining_turnsが0以下になっている")

        metadata = {}
        metadata["remaining_turns"] = self.remaining_turns

        plan_str = self.get_expert_story_plan(self.session_idx)
        if plan_str is None:
            logger.info("対話プランが生成されていません。対話プランを生成します。")
            plan_str = self._generate_expert_story_plan(
                reviewer_prompt, messages, llm_service
            )
            logger.info(f"対話プランを生成しました。\n{plan_str}")
            self.set_expert_story_plan(plan=plan_str)

        user_prompt = reflection_expert_story_plan_prompt.substitute(
            dialogue_plan=plan_str,
            dialogue_history=messages2str(messages),
            remaining_turns=self.remaining_turns,
            episode_reflection_guideline=EPISODE_REFLECTION_GUIDELINE,
        )

        reflection_expert_story_plan = LLMRequestParam(
            model=self.model_name,
            system=reviewer_prompt,
            messages=[LLMMessage(role="user", content=user_prompt)],
        )

        user_prompt = expert_story_end_checking_prompt.substitute(
            dialogue_history=messages2str(messages),
        )

        expert_story_end_checking = LLMRequestParam(
            model=self.model_name,
            system=reviewer_prompt,
            messages=[LLMMessage(role="user", content=user_prompt)],
        )

        data_list = llm_service.request_json_parallel(
            [
                reflection_expert_story_plan,
                expert_story_end_checking,
            ]
        )

        data = data_list[0]
        expert_state = data.get("expert_state", "")  # 熟練者の現在の反応や態度
        progress = data.get("progress", "")  # 知識抽出の進捗状況
        time_check = data.get("time_check", "")  # 時間管理の状況
        strategy = data.get("strategy", "")  # 次の対話戦略
        reviewer_suggestion = f"""
熟練者の状態: {expert_state}
進捗状況: {progress}
時間管理: {time_check}
次の対話戦略: {strategy}
""".strip()
        metadata["reviewer_suggestion"] = reviewer_suggestion

        data = data_list[1]
        should_end_conversation = data.get("should_end_conversation", False)
        reason = data.get("reason", "")
        metadata["should_end_conversation"] = should_end_conversation
        metadata["should_end_conversation_reason"] = reason
        if should_end_conversation:
            self.remaining_turns = 1

        request_messages = []
        user_prompt = execute_expert_story_plan_prompt.substitute(
            dialogue_plan=self.expert_story_plan[self.session_idx],
            strategy=strategy,
            dialogue_history=messages2str(messages),
            remaining_turns=self.remaining_turns,
            conversation_guideline=EPISODE_CONVERSATION_GUIDELINE,
            question_guideline=EPISODE_RESPONSE_GUIDELINE,
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=interviewer_prompt,
            messages=[LLMMessage(role="user", content=user_prompt)],
        )
        request_messages.append(request_param)

        if self.is_last_expert_story_message():
            user_prompt = ""
            if self.knowhow_format == "topic_based":
                user_prompt = topic_based_knowhow_generation_prompt.substitute(
                    dialogue_history=messages2str(messages),
                    interviewer_prompt=interviewer_prompt,
                    reviewer_prompt=reviewer_prompt,
                    topic_based_knowhow_format_definition=topic_based_knowhow_format_definition,
                    knowhow_format=topic_based_knowhow_format,
                )
            elif self.knowhow_format == "qa_based":
                question_str = "\n".join(
                    [
                        f"{i+1}. {question.content}"
                        for i, question in enumerate(dialogue_info["questions"])
                    ]
                )
                user_prompt = qa_based_knowhow_generation_prompt.substitute(
                    dialogue_history=messages2str(messages),
                    interviewer_prompt=interviewer_prompt,
                    reviewer_prompt=reviewer_prompt,
                    question=question_str,
                    knowhow_format=qa_based_knowhow_format,
                )
            request_param = LLMRequestParam(
                model=self.model_name,
                system=reviewer_prompt,
                messages=[LLMMessage(role="user", content=user_prompt)],
            )
            request_messages.append(request_param)

        data_list = llm_service.request_json_parallel(
            request_messages,
        )

        if self.is_last_expert_story_message():
            return {"content": data_list[0].get("content", []), "knowhow": data_list[1]}
        else:
            return {"content": data_list[0].get("content", [])}

    def update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        if self.is_last_expert_story_message():
            self.remaining_turns = None
            return {"judge": True}
        else:
            return {"judge": False}

    def play(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict,
    ):
        response = self._generate_response(
            llm_service,
            messages,
            interviewer_prompt,
            reviewer_prompt,
            dialogue_info,
        )
        return response

    def _generate_expert_story_plan(
        self,
        reviewer_prompt: str,
        messages: list[LLMMessage],
        llm_service: LLMServiceAdapter,
    ) -> str:
        # ここでは全ての対話履歴をinputする
        user_prompt = analyze_dialogue_history_prompt.substitute(
            dialogue_history=messages2str(messages),
            remaining_turns=self.remaining_turns,
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=reviewer_prompt,
            messages=[LLMMessage(role="user", content=user_prompt)],
        )
        plan_str = llm_service.request(request_param)
        return plan_str

    def set_expert_story_plan(self, plan: str, session_idx: int | None = None) -> None:
        if session_idx is None:
            self.expert_story_plan[self.session_idx] = plan
        else:
            self.expert_story_plan[session_idx] = plan

    def get_expert_story_plan(self, session_idx: int | None = None) -> str:
        if session_idx is None:
            return self.expert_story_plan.get(self.cur_session_idx, None)
        else:
            return self.expert_story_plan.get(session_idx, None)

    def is_last_expert_story_message(self) -> bool:
        return self.remaining_turns == 1

    def output_status(self, **kwargs) -> dict[str, str]:
        return {}

    # 上記output_statusの内容をもとにselfの内容を更新する
    def input_status(self, **kwargs):
        for key in ["remaining_turns"]:
            if key in kwargs:
                setattr(self, key, kwargs[key])
