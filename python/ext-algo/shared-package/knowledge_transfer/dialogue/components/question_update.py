import json
from string import Template

from knowledge_transfer.dialogue.components import QuestionInfo
from knowledge_transfer.dialogue.shared_setting import messages2str
from knowledge_transfer.utils.llm import LLMMessage

hypothesis_modification_prompt = Template(
    """「過去の対話で行われた質疑応答一覧」「直近の対話履歴」を見ながら、質問リストの回答仮説を更新してください。

# 修正の際の手順
1. まず、 修正前の質問情報の{hypothesis}に対し、「過去の対話で行われた質疑応答一覧」「直近の対話履歴」の中に関連性の高い知識があるか否かを確認する
    - 関連性の高い知識が見つからない場合は、{related_knowhow_type}に"other"を出力する
    - 見つかった場合は、{related_knowhow_type}に"related"を出力する

2. {related_knowhow_type}が"related"の場合のみ、以下を実施する
    a. {related_knowhow}の情報のみをもとに、回答仮説を修正し、{updated_hypothesis}に出力する


# 注意事項
- 対話の中で得られた知識を反映し、すでに得られた知識と矛盾しない回答仮説を生成すること
- 出力が不要な要素はnullを出力すること
- 全て日本語で出力すること

# 過去の対話で行われた質疑応答一覧:
${qa_based_knowhow_str}

# 修正前の質問情報:
${q_str}

# 直近の対話履歴:
${recent_dialogue_str}

Output format
```json
${updated_q_list_format}
```
"""
)


def make_output_format_str() -> str:
    output_dict = {
        "related_knowhow_type": "str",
        "updated_hypothesis": "str",
    }
    return json.dumps(output_dict, indent=2)


def make_qa_based_knowhow_str(qa_based_knowhow_dict: dict) -> str:
    idx = 0
    output_str = ""
    # 知識辞書から QAペアのリストを取得
    qa_pairs = qa_based_knowhow_dict.get("知識", {}).get("QAペア", [])

    for qa_pair in qa_pairs:
        output_str += f"- 質問{idx}: {qa_pair.get('質問', 'なし')}\n"
        output_str += f"- 回答{idx}: {qa_pair.get('回答', 'なし')}\n"
        output_str += f"- 補足{idx}: {qa_pair.get('補足', 'なし')}\n"
        idx += 1

    if output_str == "":
        raise ValueError(
            "実行失敗。ノウハウが正しいフォーマットで生成されているかご確認ください"
        )

    return output_str


def make_question_update_instructions(
    update_question_list: list[QuestionInfo],
    past_dialogue_history: list[LLMMessage],
    past_knowhow: dict,
    n_histories: int = 10,
) -> list[str]:
    """
    q_listの質問情報をアップデートする
    """
    qa_based_knowhow_str = make_qa_based_knowhow_str(past_knowhow)

    recent_dialogue_str = (
        messages2str(past_dialogue_history, n_histories)
        if past_dialogue_history is not None and len(past_dialogue_history) > 0
        else "なし"
    )

    instructions = []
    for q in update_question_list:
        q_str = q.to_text()
        instructions.append(
            hypothesis_modification_prompt.substitute(
                qa_based_knowhow_str=qa_based_knowhow_str,
                q_str=q_str,
                recent_dialogue_str=recent_dialogue_str,
                updated_q_list_format=make_output_format_str(),
            )
        )

    return instructions
