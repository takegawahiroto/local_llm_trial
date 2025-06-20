from string import Template

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.shared_setting import (
    EXPERT_STORY_START_EXAMPLE_PROMPT,
    messages2str,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter

expert_story_start_asking_prompt = Template(
    """
対話履歴に続くように、以下の要素を含めた自然な確認の文章を生成してください：

1. これまでの質疑応答への感謝（必須要素）
   - 資料についての質問に丁寧に答えていただいたことへの感謝
   - 相手の説明の分かりやすさや詳しさへの言及

2. 経験談を伺いたい意図の説明（必須要素）
   - ${topic}に関する${name}さんの実際の開発経験やエピソードを伺いたい旨
   - それによって、より実践的な理解を深めたい意図

3. 確認（必須要素）
   - もう少しお時間を頂戴できるかどうかの確認
    - 例）「もう少しだけお時間をいただいてもよろしいでしょうか」「もう少しだけお話を伺わせていただけますでしょうか」
   - 経験談を伺うことへの許可を丁寧に伺う

上記の要素を自然な流れで組み合わせてください。
作成にあたっては、下記の対話例を参考にしてください。
${EXPERT_STORY_START_EXAMPLE_PROMPT}

# 対話履歴:
${dialogue_history}

# Output format
以下のJSON形式で出力してください。
なお、"content"内で改行はしないこと。
```json
{
    "content": str
}
```
"""
)


class ExpertStoryStart(BaseComponent):
    def __init__(self, model_name: str, topic: str):
        super().__init__()
        self.model_name = model_name
        self.topic = topic

    def _generate_response(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        name: str,
    ):
        dialogue_history_str = messages2str(messages)
        instruction_prompt = expert_story_start_asking_prompt.substitute(
            dialogue_history=dialogue_history_str,
            EXPERT_STORY_START_EXAMPLE_PROMPT=EXPERT_STORY_START_EXAMPLE_PROMPT,
            name=name,
            topic=self.topic,
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=interviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction_prompt)],
        )
        response = llm_service.request_json(request_param)
        return response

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
            dialogue_info["name"],
        )
        return {"content": response["content"]}

    def update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ) -> bool:
        if len(messages) < 2:
            return {"judge": False}
        return {"judge": True}
