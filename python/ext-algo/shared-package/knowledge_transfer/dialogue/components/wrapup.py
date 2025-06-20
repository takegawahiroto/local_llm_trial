from string import Template

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.components.question_dataclass import QuestionInfo
from knowledge_transfer.dialogue.shared_setting import (
    WRAPUP_EXAMPLE_PROMPT,
    messages2str,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter

wrapup_prompt = Template(
    """
# 目的
対話履歴に続く、自然な会話終了の文章を生成する

# 必須要素と構成
以下の3つの要素をこの順序で構成すること。

## 1. 振り返り（reflection）
- ${topic}について学んだ具体的な内容への言及
  * 「本日学んだこと」を見て、1-2個の具体例を簡潔に挙げること
  * 曖昧な表現を避け、具体的な内容を言及すること
  * 冗長になるため、ここでお礼は言わず3のclosingで行うこと
  * その他、過去の対話の中ですでに言及した内容と重複する内容は省略してください

## 2. 成果物の共有（share_result）
- 以下の内容を、自然な流れで必ず含める:
  「本日教えていただいた事項を含め、今までの会話で得られたノウハウは、csvファイルとしてダウンロードしていただくことが可能です。」

## 3. 締めくくり（closing）
- 今後も機会があれば相談させていただきたい旨の表明
- 最後の感謝の言葉

# 形式要件
- 上記の要素を自然な流れで組み合わせること
- 直前の対話履歴に応じて、各要素の内容は臨機応変に調整すること

# 参考対話例
${WRAPUP_EXAMPLE_PROMPT}

# 本日学んだこと
${topic_based_knowhow}

# 対話履歴
${dialogue_history}

# 出力形式
以下のJSON形式で、自然な応答を出力してください。
```json
{
    "introduction": str,  // 1. 会話終了への導入
    "reflection": str,    // 2. 振り返り
    "share_result": str,  // 3. 成果物の共有
    "closing": str        // 4. 締めくくり
}
```

なお、各要素内で改行はしないこと。
"""
)

final_wrapup_prompt = Template(
    """
# 目的
全セッションの最後として、対話全体を締めくくる自然な文章を生成する

# 必須要素と構成
以下の4つの要素をこの順序で構成すること。

## 1. 会話終了への導入（introduction）
- 全セッションの完了を伝える
  * 以下のような表現を状況に応じて使い分けること:
    - 「予定していた全てのセッションが完了いたしましたので、最後の締めくくりをさせていただきます」
    - 「これまで${total_sessions}回に渡りご協力いただき、全てのセッションが完了いたしました」
  * 直前の発言への応答と自然な接続を設けること

## 2. 振り返り（reflection）
- 全セッションを通じて得られた主な学びについて
  * ${topic}を含む、これまでの主要なトピックへの言及
  * 特に印象に残った内容や重要な学びを2-3点挙げること
  * 具体的な内容を簡潔に言及すること

## 3. 成果物の共有（share_result）
- 以下の内容を自然な流れで含める:
  「これまでの全セッションで得られたノウハウは、csvファイルとしてダウンロードしていただくことが可能です。ぜひご活用ください。」

## 4. 締めくくり（closing）
- 長期に渡るご協力への深い感謝
- 学びを活かして実践していく意欲の表明
- 今後も機会があれば相談させていただきたい旨の表明

# 形式要件
- 上記の要素を自然な流れで組み合わせること
- 最終セッションにふさわしい、より丁寧で温かみのある表現を心がけること

# 本日学んだこと
${topic_based_knowhow}

# 対話履歴
${dialogue_history}

# 出力形式
以下のJSON形式で、自然な応答を出力してください。
```json
{
    "introduction": str,  // 1. 会話終了への導入
    "reflection": str,    // 2. 振り返り
    "share_result": str,  // 3. 成果物の共有
    "closing": str        // 4. 締めくくり
}
```

なお、各要素内で改行はしないこと。
"""
)


class WrapUp(BaseComponent):
    def __init__(self, model_name: str, question_info: QuestionInfo, session_idx: int):
        super().__init__()
        self.model_name = model_name
        self.question_info = question_info
        self.session_idx = session_idx

    def _generate_response(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict[str, str],
    ):
        request_param = None
        dialogue_history = messages2str(messages)
        if self.session_idx == self.question_info.get_max_session_idx():
            user_prompt = final_wrapup_prompt.substitute(
                topic=self.question_info.topic,
                topic_based_knowhow=dialogue_info["knowhow"],
                total_sessions=self.question_info.get_max_session_idx() + 1,
                dialogue_history=dialogue_history,
            )
            request_param = LLMRequestParam(
                model=self.model_name,
                system=interviewer_prompt,
                messages=[LLMMessage(role="user", content=user_prompt)],
            )
        else:
            user_prompt = wrapup_prompt.substitute(
                topic=self.question_info.topic,
                topic_based_knowhow=dialogue_info["knowhow"],
                dialogue_history=dialogue_history,
                WRAPUP_EXAMPLE_PROMPT=WRAPUP_EXAMPLE_PROMPT,
            )
            request_param = LLMRequestParam(
                model=self.model_name,
                system=interviewer_prompt,
                messages=[LLMMessage(role="user", content=user_prompt)],
            )

        data = llm_service.request_json(request_param)
        content = "\n".join(data.values())
        return {"content": content}

    def play(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict[str, str],
    ):
        response = self._generate_response(
            llm_service,
            messages,
            interviewer_prompt,
            reviewer_prompt,
            dialogue_info,
        )
        return {"content": response["content"], "is_finished": True}

    def update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ) -> bool:
        return {"judge": True}
