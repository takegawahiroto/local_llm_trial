from string import Template

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.shared_setting import (
    QUESTION_START_START_ASKING_EXAMPLE_PROMPT,
    messages2str,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter

question_start_asking_prompt = Template(
    """
対話履歴に続くように、具体の質問をしてもいいかの確認を行ってください。
1. 相手の発話に対してリアクションをとってください。
2. 「今後もっと${name}さんのこともお伺いさせて欲しい」「今回は今回は${topic}の話だが、いつか詳しく聞かせてほしい」などを1文で伝え、ヒアリングを終了すること。
3. 自然な流れで、これから${topic}についての質問をしてもいいか、確認を行ってください。（もし事前に質問するなと言われている場合は、うまく説得すること）

${QUESTION_START_START_ASKING_EXAMPLE_PROMPT}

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


class QuestionStart(BaseComponent):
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
        instruction_prompt = question_start_asking_prompt.substitute(
            dialogue_history=dialogue_history_str,
            QUESTION_START_START_ASKING_EXAMPLE_PROMPT=QUESTION_START_START_ASKING_EXAMPLE_PROMPT,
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
