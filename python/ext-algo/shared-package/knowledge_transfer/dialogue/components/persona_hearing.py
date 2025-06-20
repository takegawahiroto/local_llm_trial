import json
from string import Template

from dotenv import load_dotenv

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.components.question_dataclass import PersonaQuestion
from knowledge_transfer.dialogue.shared_setting import (
    PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT,
    PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT,
    messages2str,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter

load_dotenv()

persona_hearing_prompt = Template(
    """
あなたと対話相手はお互いに初対面です。対話履歴に続くように、1と2をみたす発話を生成してください。

1. 1-1と1-2のどちらかを選択して、以下を行ってください。
- 1-1: 対話履歴がない場合は、まず自己紹介をし、以下を1文で伝えてください。
    - 自分の身分を名乗ること
    - 時間をとっていただいたことへの感謝
    - 資料を読んでいたがよくわからず、教えてほしいこと
    ${PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT}
- 1-2: 対話履歴がある場合は、相手の発話に好意的なリアクションをしてください。

2. 次に、以下の項目のうち回答がいただけていない質問を上から1つずつヒアリングしてください。
${question_list_str}
（${PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT}）
各箇条書きの内容は、文脈に則した形に直しつつ、情報量を失わないようにヒアリングすること。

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

persona_getting_prompt = Template(
    """
対話履歴をもとに、対話相手の話者情報を更新してください。対話履歴がない/もしくは読み取れない要素は、nullとすること。

対話履歴:
${dialogue_history}

更新したい情報:
${persona_info}

Output format
```json
${persona_format}
```
"""
)


class PersonaHearing(BaseComponent):
    def __init__(self, persona_q_list: list[PersonaQuestion], model_name: str):
        super().__init__()
        self.persona_q_list = persona_q_list
        self.persona_info = self._init_persona_info(self.persona_q_list)
        self.model_name = model_name

    def _init_persona_info(self, persona: list[PersonaQuestion]):
        persona_info = dict()
        for persona_q in persona:
            persona_info[persona_q.key] = None
        return persona_info

    def _generate_response(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        instruction_prompt = persona_hearing_prompt.substitute(
            persona_info=self.persona_info,
            question_list_str=self._make_question_list_str(self.persona_q_list),
            dialogue_history=messages2str(messages),
            PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT=PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT,
            PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT=PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT,
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=interviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction_prompt)],
        )
        response = llm_service.request_json(request_param)
        return response

    def _make_question_list_str(self, persona_q_list: list[PersonaQuestion]):
        question_list_str = ""
        for persona_q in persona_q_list:
            question_list_str += f"- {persona_q.question}\n"
        return question_list_str

    def _update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        instruction_prompt = persona_getting_prompt.substitute(
            persona_info=self.persona_info,
            dialogue_history=messages2str(messages),
            persona_format=json.dumps(self.persona_info),
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=reviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction_prompt)],
        )
        self.persona_info = llm_service.request_json(request_param)
        for key, value in self.persona_info.items():
            if value is None:
                return {"judge": False, "persona_info": self.persona_info}
        return {"judge": True, "persona_info": self.persona_info}

    def update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        if len(messages) < 2:
            return {"judge": False}
        return self._update_status(
            llm_service, messages, interviewer_prompt, reviewer_prompt
        )

    def play(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict,
    ):
        response = self._generate_response(
            llm_service, messages, interviewer_prompt, reviewer_prompt
        )
        return {"content": response["content"], "persona_info": self.persona_info}

    def output_status(self, **kwargs) -> dict[str, str]:
        return {
            "persona_info": self.persona_info,
        }

    def input_status(self, **kwargs):
        if "persona_info" in kwargs:
            self.persona_info = kwargs["persona_info"]
