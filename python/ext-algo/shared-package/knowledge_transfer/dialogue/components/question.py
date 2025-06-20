from string import Template

from knowledge_transfer.dialogue.components.base import BaseComponent
from knowledge_transfer.dialogue.components.question_dataclass import QuestionInfo
from knowledge_transfer.dialogue.shared_setting import (
    messages2str,
    verification_additional_goals,
)
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter

question_prompt = Template(
    """
あなたはインタビュイーから暗黙知を引き出す対話エージェントです。
与えられた情報をもとに、効果的に質問を行い、インタビュイーの知識を最大限引き出すことが目的です。

## 入力情報
### 対話履歴
${dialogue_history}

### 資料からあなたが得た知識
${knowledge_context}

### 質問情報
${question_context}

## タスク
上記の情報を基に、インタビュイーに対する効果的な質問を生成してください。

## 処理プロセス
- [反応] インタビュイーの返答に対して、自然で適切な相槌を打つこと。
    例）
    - 相手がこちらの質問に詳しく説明してくれている場合: 「ありがとうございます」+「しっかり理解できた」ことを伝える
    - 相手が質問にわからない/答えられないと発言している場合: 「なるほど」+「承知した」ことを伝える
${page_statement}
- [質問の意図や背景を提示] {質問情報}を参考に、ドキュメントから理解できた部分と、理解したい部分（これから行う質問の意図）に言及してください
    - 使用すべきワード: 〜は分かったが、〜が理解できていない
    - 使用すべきワード: 〜について学んだが、〜についてさらに理解したい

- [質問の提示] 具体的で明確な質問を1つだけ提示
    - 複数の質問の羅列は避ける
    - オープンエンドな質問は避け、できるだけYes/Noで答えられる形式に

- [仮説の提示] 質問に対する自身の推測や仮説を必ず含める
    - 使用すべきワード: おそらく〜ではないかと考えているが、合っているか
    - 使用すべきワード: 〜という理解で合っているか

## 注意点
- 一度の発話で扱う質問は必ず1つに限定してください。
- 「〜と〜について教えて」「〜か？また、〜か？」のような複数の質問の羅列は避けてください。
- 対話履歴に対して自然に続くように質問を構成してください。
- 口頭での会話であることに注意し、不要な例示などを省き、端的に質問してください。

## 出力フォーマット
下記のフォーマットで出力してください。
```json
{
    "content": "生成された質問文"
}
```
"""
)


# ここは本デモとは差分あり
deep_question_prompt = Template(
    """
対話履歴に続くように、不明点を質問をしてください。
## 入力情報
### 対話履歴
${dialogue_history}

### 資料からあなたが得た知識
${knowledge_context}

### 質問情報
${question_context}

## 出力フォーマット
下記のフォーマットで出力してください。
```json
{
    "content": "生成された質問文"
}
```
"""
)

page_statement = Template(
    """
- [質問箇所の提示] 自然な相槌を打ちつつ、ドキュメントの情報に言及しながら次の質問をすることを伝えてください。以下の文に含まれる情報は漏れなく伝えること。
    - ${example}
"""
)

verification_prompt = Template(
    """
インタビュイーとAIとの直近の対話を通して、質問の回答が十分得られているかを判定してください。
この時、インタビュイーの回答だけでなく、AIの追加質問も踏まえて、十分な情報が対話で登場したかどうかを判定してください。
例えば、AIの追加質問に十分な回答仮説が含まれている場合は、インタビュイーの回答がYes/Noのみであっても、回答仮説分の情報が得られたと考えて良いです。
また、相手が明確に「わからない」などの意思表明をしている場合も、is_satisfiedをtrueにしてください。

# 対話履歴
${dialogue_history}

# 質問情報
${question_context}

# 基準
${goal}

# Output format
```json
{{
    "is_satisfied": bool,
}}
```
"""
)


class Question(BaseComponent):
    def __init__(self, model_name: str, question_info: QuestionInfo, session_idx: int):
        super().__init__()
        self.model_name = model_name
        self.question_info = question_info
        self.current_question_idx = 0
        self.last_question_idx = None
        self.session_idx = session_idx
        self.repeat_count = 0  # 同じ質問の繰り返し回数を追跡

    def _generate_response(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        current_question = self.question_info.get_questions_by_session(
            self.session_idx
        )[self.current_question_idx]
        knowledge_context = self.question_info.get_knowledge_by_page(
            page_name=current_question.page_name, output_type="str"
        )

        # 前のターンと異なる質問の場合は、ページ提示などをする
        if (
            self.last_question_idx is None
            or self.last_question_idx != self.current_question_idx
        ):
            instruction_prompt = question_prompt.substitute(
                dialogue_history=messages2str(messages),
                knowledge_context=knowledge_context,
                question_context=current_question.to_text(),
                page_statement=self._make_page_statement(),
            )
            self.repeat_count = 0  # 新しい質問に移ったらカウントをリセット
        # 質問の繰り返しの場合は、文脈に合わせて深掘りをする
        else:
            instruction_prompt = deep_question_prompt.substitute(
                dialogue_history=messages2str(messages),
                knowledge_context=knowledge_context,
                question_context=current_question.to_text(),
            )
            self.repeat_count += 1  # 同じ質問を繰り返すたびにカウントを増やす
        request_param = LLMRequestParam(
            model=self.model_name,
            system=interviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction_prompt)],
        )
        response = llm_service.request_json(request_param)
        return response

    def _make_page_statement(self):
        current_question = self.question_info.get_questions_by_session(
            self.session_idx
        )[self.current_question_idx]
        if self.current_question_idx == 0:
            conjunction = (
                f"それでは早速、画面左側に表示されている、{self.question_info.topic}の"
            )
        else:
            if (
                self.question_info.get_questions_by_session(self.session_idx)[
                    self.current_question_idx - 1
                ].page_name
                == current_question.page_name
            ):
                conjunction = "引き続き"
            else:
                conjunction = "次に、"
        example = f"{conjunction}{current_question.page_name}について教えて"
        page_statement_template = page_statement.substitute(example=example)
        return page_statement_template

    def _update_status(
        self,
        llm_service: LLMServiceAdapter,
        messages: list[LLMMessage],
        interviewer_prompt: str,
        reviewer_prompt: str,
    ):
        current_question = self.question_info.get_questions_by_session(
            self.session_idx
        )[self.current_question_idx]
        goal_list = [current_question.purpose] + verification_additional_goals
        goal_str = "\n".join("- " + goal for goal in goal_list)

        instruction_prompt = verification_prompt.substitute(
            dialogue_history=messages2str(messages),
            question_context=current_question.to_text(),
            goal=goal_str,
        )
        request_param = LLMRequestParam(
            model=self.model_name,
            system=reviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction_prompt)],
        )
        response = llm_service.request_json(request_param)

        judge = False
        self.last_question_idx = self.current_question_idx

        # 同じ質問を2回したら次に進む、または回答が十分だった場合も次に進む
        if response.get("is_satisfied", False) or self.repeat_count >= 1:
            self.current_question_idx += 1
            self.repeat_count = 0  # 次の質問に進んだらカウントをリセット

        if (
            len(self.question_info.get_questions_by_session(self.session_idx))
            == self.current_question_idx
        ):
            judge = True

        return {"judge": judge, "is_satisfied": response.get("is_satisfied", False)}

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
        return {"content": response["content"]}

    # selfの内容を全て返却する
    def output_status(self, **kwargs) -> dict[str, str]:
        return {
            "current_question_idx": self.current_question_idx,
            "last_question_idx": self.last_question_idx,
            "repeat_count": self.repeat_count,  # 繰り返し回数も状態として保存
        }

    # 上記output_statusの内容をもとにselfの内容を更新する
    def input_status(self, **kwargs):
        for key in ["current_question_idx", "last_question_idx", "repeat_count"]:
            if key in kwargs:
                setattr(self, key, kwargs[key])
