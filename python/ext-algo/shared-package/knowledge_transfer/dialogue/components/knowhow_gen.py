from string import Template
from typing import Literal

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.shared_setting import (
    messages2str,
    qa_based_knowhow_format,
    topic_based_knowhow_format,
    topic_based_knowhow_format_definition,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter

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

2. メインの質問それぞれに対する回答、さらに、対話から読み取れる回答の補足事項をノウハウとしてまとめてください。
・インタビュイーの発言から明らかに推察できる内容のみで構成されており、少なくともメインの質問を満たす情報を含むものである必要があります。
・事前知識やあなたの意見や感想は含まず、インタビュイーが直接発言した内容から明らかに断定できる内容のみを抽出します。

3. 2.の内容を以下の様に確認、修正してください。
・である調、体言止めで端的に出力します。
・回答は、具体的で詳細な情報を保ちつつ2,3行程度に収めてください。
・補足事項は、具体的で詳細な情報を保ちつつ2,3行程度に収めてください。
・インタビュイーとの対話から回答を得られなかった場合、その質問の回答と補足はnullにしてください。

3. 以下の JSON 形式でノウハウを提示してください。各フィールドは日本語で記入してください：
```json
${knowhow_format}
```
"""
)

# 生成ノウハウの修正を受け付けるver
show_knowhow_prompt = Template(
    """
対話履歴に続くように、以下の3点のみを伝えること。下記以外の内容を伝えないように注意してください。
1. 「ありがとうございます」などの感謝の相槌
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


class KnowhowGen(BaseComponent):
    def __init__(
        self, model_name: str, knowhow_format: Literal["topic_based", "qa_based"]
    ):
        super().__init__()
        self.model_name = model_name
        self.knowhow_format = knowhow_format

    def _generate_response(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        instruction_prompt = show_knowhow_prompt.substitute(
            dialogue_history=messages2str(messages),
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=reviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction_prompt)],
        )
        response = llm_service.request_json(request_param)
        return response

    def _generate_knowhow(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict[str, str],
    ):
        question_str = "\n".join(
            [
                f"{i+1}. {question.content}"
                for i, question in enumerate(dialogue_info["questions"])
            ]
        )
        if self.knowhow_format == "topic_based":
            prompt = topic_based_knowhow_generation_prompt.substitute(
                dialogue_history=messages2str(messages),
                interviewer_prompt=interviewer_prompt,
                reviewer_prompt=reviewer_prompt,
                topic_based_knowhow_format_definition=topic_based_knowhow_format_definition,
                knowhow_format=topic_based_knowhow_format,
            )
        elif self.knowhow_format == "qa_based":
            prompt = qa_based_knowhow_generation_prompt.substitute(
                dialogue_history=messages2str(messages),
                interviewer_prompt=interviewer_prompt,
                reviewer_prompt=reviewer_prompt,
                question=question_str,
                knowhow_format=qa_based_knowhow_format,
            )

        request_param = LLMRequestParam(
            model=self.model_name,
            system=interviewer_prompt,
            messages=[LLMMessage(role="user", content=prompt)],
        )
        response = llm_service.request_json(request_param)
        return response

    def update_status(self, **kwargs):
        return {"judge": True}

    def play(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
        dialogue_info: dict[str, str],
    ):
        response = self._generate_response(
            llm_service, messages, interviewer_prompt, reviewer_prompt
        )
        knowhow = self._generate_knowhow(
            llm_service, messages, interviewer_prompt, reviewer_prompt, dialogue_info
        )
        return {"content": response["content"], "knowhow": knowhow}
