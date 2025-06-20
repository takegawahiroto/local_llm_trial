from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage
from .shared_setting import messages2str

question_prompt = Template(
    """
下記の情報を基に、熟練社員への最も効果的な質問を生成してください。

## 入力情報
### 対話履歴
${dialogue_history}

### 資料から得た知識
${knowledge_context}

### 質問情報
${question_context}

## 指示
### まず、質問を投げかける前に下記の要素を必ず発話に含めてください
${page_statement}

### 次に、下記の順番で最適な質問方法を検討し、生成してください
- 質問情報からフォーカスを特定し、それらを分解する
   - 最も重要な1つのフォーカスだけを今回のターンで取り上げる
   - 複数の要素（例：「理由」と「必要性」）が含まれている場合は、より基本的な要素（「理由」）を優先する
   - 関連する他のフォーカスは明示的に後続のターンに回すことを意識する

- 熟練者が答えやすい「目的指向型質問」を下記の要素で構成する:
  上で与えられた「質問情報」をもとに、以下の要素を「対話履歴」の文脈に合わせて自然な順序で組み合わせてください。
  必須の要素は必ず含め、その他の要素は必要に応じて柔軟に取り入れてください。
  1. トピック導入: 質問したい具体的なトピックを明確に提示する（必要に応じて）
  2. 自分の理解と仮説の提示: トピックに関する自分の理解および仮説を具体的に述べる（必須）
    - 仮説を述べる際は「〜ではないかと推測しています」「〜という理解です」など、自信度に応じた明確なフレーミングを使用する
    - 資料から得た知識を根拠として引用し、仮説の論理的根拠を示す
  3. 目的の共有: なぜこの情報が必要なのか、どう活用したいのかを簡潔に述べる（必要に応じて）
  4. 質問: 自分の理解と仮説をもとに、具体的な問いかけをClosed Questionで明確に示す（必須）
   - Closed Questionとは、はい/いいえの形式で答えられる問いでありながらも、専門家がさらに追加情報を提供したくなるような質問形式です
   - 質問の形式例:
     ✓ 「〜という要因が主な理由だと考えてよいでしょうか？」
     ✓ 「〜という点が重視された結果なのでしょうか？」
   - 専門家の思考を引き出す補助輪として機能させる:
     ✓ 「サラサラ雪が最も浸入しやすいため、この条件が採用されたのでしょうか？」（仮説を示しつつ確認を求める）
     ✓ 「この評価条件は、最悪ケースを代表していると理解していますが、正しいでしょうか？」（理解を示しつつ確認する）
     ✗ 「どのような理由で評価条件が選ばれましたか？」（オープンクエスチョン）
     ✗ 「評価条件について教えてください」（漠然としたオープンクエスチョン）

## 禁止事項
- NEVER ask about multiple topics or related items in a single question.
- NEVER include redundant greetings or formal thanks.
- NEVER include unnatural text-based expressions such as parentheses (e.g., "〜でしょうか？(pX)" or "(optional)") in spoken content for voice dialogue.

## 出力フォーマット
以下のJSON形式で出力してください。
```json
{
    "focus_analysis": {
        "identified_focuses": list[str],  // 質問情報から特定した全てのフォーカス
        "current_focus": str,         // 今回のターンで取り上げるフォーカス
        "future_focuses": list[str]       // 後続のターンで取り上げる予定のフォーカス
    },
    "content": str, // 熟練者に対する発話内容をここに生成してください
    "validation": { // 熟練者に対する発話内容の妥当性をチェックしてください
        "is_single_question": bool,  // 一度の発話で扱う質問は必ず1つに限定してください
        "is_closed_question": bool,  // 質問は必ず閉じた質問にしてください
        "question_count": int,        // 検出された質問の数
        "has_redundant_greeting": bool, // 冗長な挨拶や形式的なお礼は避けてください
        "has_multiple_focus": bool    // 複数のフォーカスを含んでいないかのチェック
    }
}
```
"""
)

page_statement = Template(
    """
- [状況に応じた簡潔な反応] 対話履歴を分析し、相手の直前の応答に対して文脈に適した自然な反応を生成してください：
    - 相手が肯定的な応答をした場合: 「ありがとうございます」など状況に応じた適切な感謝や理解の表明を簡潔に
    - 相手が否定的な応答をした場合: 「ご指摘ありがとうございます」「なるほど、理解できました」など、文脈に合わせた謝意や認識修正の表明
    - 相手が質問にわからない/答えられないと発言している場合: 「承知しました」など、理解を表明した上で話題転換へ
    - 相手が逆質問をしてきた場合: 「ご質問ありがとうございます」などと謝意を示した上で、簡潔に回答し「その点について後ほど詳しくお話しできればと思います」などと述べて元の話題に戻す
- [質問箇所の提示] ドキュメントの該当箇所を明確に言及し、次の質問をすることを伝えます。今回は、次の通り伝えてください。
    - ${example}
"""
)


def make_question_prompts(
    question_context: str,
    messages: list[Message],
    n_histories: int = 5,
    is_first_question: bool = False,
    document_info_str: str | None = None,
    document_detail_str: str | None = None,
    is_same_page: bool = False,
    knowhow_context: str | None = None,
) -> list[LLMMessage]:
    """
    質問を生成するためのプロンプトを生成する
    """
    if knowhow_context is None:
        knowhow_context = ""
    dialogue_history = messages2str(messages, n_histories)

    # ページ情報の説明指示を、「最初の質問か」「ページが連続しているか」により制御
    if document_info_str is None and document_detail_str is None:
        page_statement_text = ""
    else:
        # 初回質問かどうかで接続語を変える
        if is_first_question:
            conjunction = f"それでは早速、頂いた資料"
        else:
            # 前回と同じページかどうかをチェック
            if is_same_page:
                conjunction = "引き続き"
            else:
                conjunction = "次に、"

        example = f"{conjunction}{document_detail_str}について教えて"
        page_statement_text = page_statement.substitute(example=example)

    user_prompt = question_prompt.substitute(
        question_context=question_context,
        dialogue_history=dialogue_history,
        page_statement=page_statement_text,
        knowledge_context=knowhow_context,
    )
    return [
        LLMMessage(
            role="user",
            content=user_prompt,
        ),
    ]
