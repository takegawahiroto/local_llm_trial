import json
import os
import re
from string import Template

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer.core.dialogue_plan import DialoguePlan
from knowledge_transfer.core.document import KnowhowPlainItem
from knowledge_transfer.dialogue_runner.state.state_types import DialogueState, EXCLUDE_STATES_ON_KNOWHOW_EXTRACTION
from knowledge_transfer.core.session_data import SessionData
from knowledge_transfer.services.cache_decorator import CacheDecorator_v2, LocalCache
from knowledge_transfer.services.llm_v2 import (
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
)
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)
load_dotenv()

# 1つのドキュメントについての複数人のノウハウ統合は未実装のため、一時的に除外
EXCLUDE_COMMON_DOCUMENT_NAMES = [
    "【2】ねじ締結.pdf",
    "デフ・ハイポイドギヤの基礎_1_26.pdf",
]

DEBUG = False
EXTRACT_REMAIN_PROMPT = """
与えられた構造化済みノウハウにまとめられなかったノウハウが会話中にある場合は、以下の出力形式に従って構造化して抽出してください。
ただし、出力形式部分のみ出力し、出力に関する説明やその他の情報は一切不要です。
また、まとめられなかったノウハウが会話中に無い場合は、何も出力しないでください。

【会話】
{session_dialogue}

【抽出ルール】
- 熟練者の直接的な発言のみを使用し、推測は避ける
- 不完全な情報は「情報なし」と記載
- 曖昧な表現は「要確認」とマーク
- 発言に矛盾がある場合は新しい方を採用
- 「□ 引用:」には元となったAIと熟練者の該当部分の会話を記載すること。（AIの質問と熟練者の回答の会話ペアを原文そのまま）
- 全ての引用に[ref:行番号]を付記

出力形式：
---
■ ノウハウID: [連番]

□ 一行サマリー:
（条件）のときは、（アクション）をすべきである。なぜなら、（根拠）だからである。

□ 実践ポイント:
- アクション: [具体的に何をするか] [ref:行番号]
- 条件: [どのような状況で実施すべきか] [ref:行番号]
- 根拠: [なぜこのアクションが必要か] [ref:行番号]
- コツ: [効果的に実施するためのポイント] [ref:行番号]

□ 詳細情報:
- 実施者: [誰が行うべきか] [ref:行番号]
- 対象物: [何に対して行うか] [ref:行番号]
- タイミング: [いつ行うべきか] [ref:行番号]
- 場所: [どこで行うべきか] [ref:行番号]

□ 実施手順:
1. [手順1] [ref:行番号]
2. [手順2] [ref:行番号]
...

□ 注意事項:
- [重要な留意点] [ref:行番号]
- [失敗を防ぐためのポイント] [ref:行番号]

□ 事例:
- 成功事例: [効果が見られた具体例] [ref:行番号]
- 失敗事例: [問題が発生した具体例と教訓] [ref:行番号]

□ 引用:
- [ref:行番号]
  AI: [質問原文]
  熟練者: [回答原文]

---
....
二つ目以降も同様の形式で出力してください

出力:
"""


UPDATE_PROMPT = """
与えられたAIと熟練者の会話をもとに、【元のノウハウ】にある製造ノウハウに追加情報があれば追加を行います。
以下の要領で出力形式に従って結果を出力してください。

・会話からノウハウの更新や変更を加える必要がないと判断した場合
    -【元のノウハウ】だけ出力。その他の要素や更新内容の説明などは一切不要です。

・会話から新しい情報が得られノウハウの内容に更新や修正がある場合
    - 会話から新しい情報が得られノウハウの内容に更新や修正がある場合は、「□ ノウハウの更新の元となった該当の会話リスト:」「□ 更新箇所と内容の説明:」とともに、【元のノウハウ】の該当要素を更新し、[dialog:行番号]を追記し、更新内容を出力すること
    - 会話から新しい情報が得られノウハウの内容が変更された場合は、更新の理由となった会話の[dialog:行番号]を付記。
    - 「□ ノウハウの更新の元となった該当の会話リスト:」には更新の元となったAIと熟練者の該当部分の会話を記載すること。(原文そのまま記載すること）
        AI:AIからの熟練者への質問
        熟練者: その質問への熟練者の回答
    - 「□ 参照リスト:」はそのまま出力します。会話の情報で更新しないでください。
    - 全ての引用に[ref:番号]を付記、さらに会話から新しい情報が得られノウハウの内容が変更された場合は、その引用した会話の[dialog:行番号]を付記

【注意点】
- 複数のノウハウが含まれる場合は、それぞれのノウハウに対して更新がないか確認を行い、ノウハウIDを1から付与してください。
- 熟練者の発言から断定できる情報のみを使用し、推測は避けること
- 不完全な情報は「情報なし」と記載
- 曖昧な表現は「要確認」とマーク
- 発言に矛盾がある場合は新しい方を採用
- 更新の検討の結果、内容の更新や変更に至らなかった場合は、元のノウハウをそのまま出力し、「□ ノウハウの更新の元となった該当の会話リスト」「□ 会話からの更新箇所と理由の説明」は省略してください。
- 文字列中の”または’はそのまま保つこと
- 【元のノウハウ】の更新がないかだけ確認します。他のノウハウの追加は行いません。

【元のノウハウ】
{document_knowhow}

出力形式：
---
■ ノウハウID: 【元のノウハウ】のID

□ 一行サマリー:
（条件）のときは、（アクション）をすべきである。なぜなら、（根拠）だからである。

□ 実践ポイント:
- アクション: [具体的に何をするか] [ref:番号][dialog:行番号]
- 条件: [どのような状況で実施すべきか] [ref:番号][dialog:行番号]
- 根拠: [なぜこのアクションが必要か] [ref:番号][dialog:行番号]
- コツ: [効果的に実施するためのポイント] [ref:番号][dialog:行番号]

□ 詳細情報:
- 実施者: [誰が行うべきか] [ref:番号][dialog:行番号]
- 対象物: [何に対して行うか] [ref:番号][dialog:行番号]
- タイミング: [いつ行うべきか] [ref:番号][dialog:行番号]
- 場所: [どこで行うべきか] [ref:番号][dialog:行番号]

□ 実施手順:
1. [手順1] [ref:番号][dialog:行番号]
2. [手順2] [ref:番号][dialog:行番号]
...

□ 注意事項:
- [重要な留意点] [ref:番号][dialog:行番号]
- [失敗を防ぐためのポイント] [ref:番号][dialog:行番号]

□ 事例:
- 成功事例: [効果が見られた具体例] [ref:番号][dialog:行番号]
- 失敗事例: [問題が発生した具体例と教訓] [ref:番号][dialog:行番号]

□ 参照リスト:
[1] "日本語の原文をそのまま引用"
[2] "日本語の原文をそのまま引用"

□ ノウハウの更新の元となった該当の会話リスト:
- [dialog:行番号]
  AI: [質問原文]
  熟練者: [回答原文]

□ 会話からの更新箇所と理由の説明:
1. [dialog:行番号]: 更新箇所と更新の理由
2. ...

---
....
二つ目以降も同様の形式で出力してください

出力:
"""

STRUCTURE_PROMPT_TYPE1 = Template(
    """
製造ノウハウを以下の形式で構造化して抽出してください。

【抽出ルール】
- jsonのコード以外のコメントや説明などは出力はしないこと
- type並びにmetadataの値は変更しないこと
- コードブロックでコードを囲むこと（```json）
- 参照リストは削除されるため、参照リストがない状態で読んでも意味がわかるように整理して出力すること
- updateは、会話リストがある場合のみ出力すること（[dialog:行番号]は不要）
- 【条件の詳細】【根拠の詳細】【コツ】では、値の文字列の中に箇条書きが入る場合には見やすくするためにその値の中に改行(エスケープシーケンスとしての改行)を入れること。
- 【アクション】の詳細部分は【コツ】に追記すること
- 構造化する前のノウハウが「情報なし」の属性は、そのまま「情報なし」と出力してください

出力形式：
```json
[{
    "type": "type1",
    "metadata": {
        "documentName": "${document_name}",
        "page": "${page_name}"
    },
    "attributes": {
        "action": 【アクション】,
        "conditions": {
            "summary": 【条件】,
            "details": 【条件の詳細】
        },
        "rationale": {
            "summary": 【根拠】,
            "details": 【根拠の詳細】
        },
        "tips": 【コツ】
    },
    update: {
        "updatedBy": "${name}",
        "dialogHistory": [
            {
                "role": "AI",
                "content": 【質問原文】
            },
            {
                "role": "USER",
                "content": 【回答原文】
            }
        ]
    }
}, 
....
二つ目以降も同様の形式で出力してください
]
```
"""
)

STRUCTURE_PROMPT_TYPE2 = Template(
    """
製造ノウハウを以下の形式で構造化して抽出してください。

【抽出ルール】
- 複数のノウハウがある場合は、その数だけ出力すること
- jsonのコード以外のコメントや説明などは出力はしないこと
- type並びにmetadataの値は変更しないこと
- コードブロックでコードを囲むこと（```json）
- 参照リストは削除されるため、参照リストがない状態で読んでも意味がわかるように整理して出力すること
- 【条件の詳細】【根拠の詳細】【コツ】では、値の文字列の中に箇条書きが入る場合には見やすくするためにその値の中に改行(エスケープシーケンスとしての改行)を入れること。
- 【アクション】の詳細部分は【コツ】に追記すること
- 製造ノウハウが与えられていない場合は空の配列を出力してください

出力形式：
```json
[{
    "type": "type2",
    "metadata": {
        "source": "対話#${session_idx}"
    },
    "attributes": {
        "action": 【アクション】,
        "conditions": {
            "summary": 【条件】,
            "details": 【条件の詳細】
        },
        "rationale": {
            "summary": 【根拠】,
            "details": 【根拠の詳細】
        },
        "tips": 【コツ】
    },
    update: {
        "updatedBy": "${name}",
        "dialogHistory": [
            {
                "role": "AI",
                "content": 【質問原文】
            },
            {
                "role": "USER",
                "content": 【回答原文】
            },
            ...
        ]
    },
}, 
....
二つ目以降も同様の形式で出力してください
]
```
"""
)


def extract_remain_knowhow_from_dialogue(
    llm_service, type1_knowhow_list: list[str], per_session_page_dialogue: list[str]
) -> list[str]:
    # GPT-o1
    # llm_service = LLMServiceAdapter(
    #     AzureOpenAI(
    #         api_key=os.getenv("AZURE_OPENAI_API_KEY_O1"),
    #         api_version=os.getenv("AZURE_OPENAI_API_VERSION_O1"),
    #         azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT_O1"),
    #     )
    # )

    # Extract unique session_idx and page_name combinations
    session_page_combinations_dict = {}
    for dialogue in per_session_page_dialogue:
        session_page_combinations_dict[dialogue["page_name"]] = dialogue["session_idx"]

    request_params = []
    session_indices = []
    page_names = []
    for page_name, session_idx in session_page_combinations_dict.items():
        session_page_dialogue = ""
        extracted_knowhows = ""
        # expert_storyの場合は、すべてのページのノウハウと比較して残りがあるかを確認
        if page_name is None:
            _page_names = dialogue_plan.get_page_list(session_idx)
            extracted_knowhows = "\n".join(
                [
                    type1_knowhow_list[_page_name]
                    for _page_name in _page_names
                    if _page_name in type1_knowhow_list
                ]
            )
            session_page_dialogue = "\n".join(
                [
                    dialogue["dialogue"]
                    for dialogue in per_session_page_dialogue
                    if dialogue["page_name"] in [page_name]
                    and dialogue["session_idx"] == session_idx
                ]
            )
        # 通常のページの場合は、該当ページのノウハウと比較して残りがあるかを確認
        else:
            extracted_knowhows = (
                type1_knowhow_list[page_name]
                if page_name in type1_knowhow_list
                else "なし"
            )
            session_page_dialogue = "\n".join(
                [
                    dialogue["dialogue"]
                    for dialogue in per_session_page_dialogue
                    if dialogue["page_name"] in [page_name]
                    and dialogue["session_idx"] == session_idx
                ]
            )
        session_indices.append(session_idx)
        # page_nameがNoneはexpert_storyの場合なので、session_idxをpage_nameとして持っておく
        if page_name is None:
            page_name = session_idx
        page_names.append(page_name)

        request_param = LLMRequestParam(
            # model=os.getenv("AZURE_OPENAI_MODEL_O1"),
            # model=os.getenv("AZURE_OPENAI_MODEL_O3_MINI"),
            model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
            system=EXTRACT_REMAIN_PROMPT.format(session_dialogue=session_page_dialogue),
            max_tokens=128000,
            messages=[
                LLMMessage(
                    role="user",
                    content="構造化済みノウハウ\n================\n"
                    + extracted_knowhows,
                )
            ],
        )
        request_params.append(request_param)
    data = llm_service.request_parallel(request_params)

    result = {}
    for idx, item in zip(page_names, data):
        if item is None or item.strip() == "":
            continue
        if idx not in result:
            result[idx] = ""
        result[idx] += "---\n" + item
    return result


def update_knowhow_with_dialogue(
    llm_service,
    document_origin_knowhow_list: list[dict],
    per_session_page_dialogue: list[str],
) -> list[str]:
    # GPT-o1
    # llm_service = LLMServiceAdapter(
    #     AzureOpenAI(
    #         api_key=os.getenv("AZURE_OPENAI_API_KEY_O1"),
    #         api_version=os.getenv("AZURE_OPENAI_API_VERSION_O1"),
    #         azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT_O1"),
    #     )
    # )

    # Extract unique session_idx and page_name combinations
    session_page_combinations_dict = {}
    for dialogue in per_session_page_dialogue:
        session_page_combinations_dict[dialogue["page_name"]] = dialogue["session_idx"]

    request_params = []
    page_names = []
    no_dialogue_page_knowhows = {}
    unique_session_idx = list(set(session_page_combinations_dict.values()))
    for session_idx in unique_session_idx:
        # document_origin_knowhow_list: 1ページごとのノウハウ(文章の中に複数のノウハウが含まれる場合がある)
        for page_name, document_knowhow in document_origin_knowhow_list.items():
            # 会話が発生していないページ
            if page_name not in session_page_combinations_dict:
                # LLMに問い合わせる必要はないので、そのまま追加
                no_dialogue_page_knowhows[page_name] = document_knowhow["knowhows"]
            # 会話が発生したページ（None込み）
            else:
                if session_idx != session_page_combinations_dict[page_name]:
                    continue
                # 該当ページとエピソードステージの会話を付き合わせる
                session_dialogue = "\n".join(
                    [
                        dialogue["dialogue"]
                        for dialogue in per_session_page_dialogue
                        if dialogue["session_idx"] == session_idx
                        and (
                            dialogue["page_name"] == page_name or dialogue["state"] == DialogueState.EXPERT_STORY
                        )
                    ]
                )
                page_names.append(page_name)
                request_param = LLMRequestParam(
                    # model=os.getenv("AZURE_OPENAI_MODEL_O1"),
                    # model=os.getenv("AZURE_OPENAI_MODEL_O3_MINI"),
                    model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
                    system=UPDATE_PROMPT.format(
                        document_knowhow=document_knowhow["knowhows"]
                    ),
                    max_tokens=128000,
                    messages=[
                        LLMMessage(
                            role="user", content="会話内容\n------\n" + session_dialogue
                        )
                    ],
                )
                request_params.append(request_param)

    data = llm_service.request_parallel(request_params)
    return dict(zip(page_names, [datum for datum in data])) | no_dialogue_page_knowhows


def extract_knowhow_ui_structure(
    llm_service, name, document_name, type_knowhow_list, knowhow_type
) -> list[str]:
    # GPT-o1
    # llm_service = LLMServiceAdapter(
    #     AzureOpenAI(
    #         api_key=os.getenv("AZURE_OPENAI_API_KEY_O1"),
    #         api_version=os.getenv("AZURE_OPENAI_API_VERSION_O1"),
    #         azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT_O1"),
    #     )
    # )

    request_params = []
    if knowhow_type == "type1":
        for doc_page_name, _knowhows in type_knowhow_list.items():
            request_param = LLMRequestParam(
                # model=os.getenv("AZURE_OPENAI_MODEL_O1"),
                # model=os.getenv("AZURE_OPENAI_MODEL_O3_MINI"),
                model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
                system=STRUCTURE_PROMPT_TYPE1.substitute(
                    name=name, document_name=document_name, page_name=doc_page_name
                ),
                max_tokens=128000,
                messages=[LLMMessage(role="user", content=_knowhows)],
            )
            request_params.append(request_param)
    else:
        for session_idx, _knowhows in type_knowhow_list.items():
            if isinstance(session_idx, str):
                session_idx = page_to_session_map[session_idx]
            request_param = LLMRequestParam(
                # model=os.getenv("AZURE_OPENAI_MODEL_O1"),
                # model=os.getenv("AZURE_OPENAI_MODEL_O3_MINI"),
                model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
                system=STRUCTURE_PROMPT_TYPE2.substitute(
                    name=name, document_name=document_name, session_idx=session_idx
                ),
                max_tokens=128000,
                messages=[LLMMessage(role="user", content=_knowhows)],
            )
            request_params.append(request_param)
    data = llm_service.request_parallel(request_params)
    return data


def add_dialogue_indices(session_messages, index=0):
    # Convert messages to string
    _dialogue = ""
    for message in session_messages:
        if message["content"].strip() == "":
            continue
        display_index = (index // 2) + 1
        role = "熟練者" if message["role"] == "user" else "AI"
        _dialogue += f"[{display_index}]{role}:" + message["content"] + "\n"
        index += 1
    return index, _dialogue


def _get_image_path_of_page(session_data: dict, page_number: int):
    for page in session_data["document_reader_result"]["document_parsed_result"][
        "pages"
    ]:
        if page["page_number"] == page_number:
            return page.get("image_path", None)
    return None


def extract_knowhow_from_session_result_as_action_json(
    llm_service: LLMServiceAdapter,
    session_data: dict,
    finished_session_idx: int,
    output_path: str = None,
):
    global dialogue_plan
    dialogue_plan = DialoguePlan(**session_data["dialogue_plan"])
    # Save results for each session
    output_dir = "outputs"
    os.makedirs(output_dir, exist_ok=True)

    # インタビュー者名
    interviewee_name = session_data["name"]

    # ドキュメントのノウハウをページ毎に展開
    document_origin_knowhow_list = {}
    for document_knowhow in session_data["document_reader_result"][
        "document_knowhow_plain"
    ]["knowhow_items"]:
        document_origin_knowhow_list[f"p.{document_knowhow['page']}"] = {
            "knowhows": KnowhowPlainItem(**document_knowhow).content
        }

    # セッション/ページ/ステージごとの会話を取得
    per_session_page_dialogue = []
    for session_idx in dialogue_plan.get_sessions():
        # 終了済みのセッションのみ対象
        if session_idx > finished_session_idx:
            continue
        doc_page_list = dict(enumerate(dialogue_plan.get_page_list(session_idx)))
        doc_page_list[None] = None  # expert_storyの場合
        index = 0
        for doc_idx, page_name in doc_page_list.items():
            for state in DialogueState:
                # 除外ステートはスキップ
                if state in EXCLUDE_STATES_ON_KNOWHOW_EXTRACTION:
                    continue
                # Filter messages for current session
                session_messages = [
                    msg
                    for msg in session_data["messages"]
                    if msg["session_idx"] == session_idx
                    and msg["doc_idx"] in [doc_idx]
                    and msg["state"] == state
                ]
                if len(session_messages) == 0:
                    continue
                # 該当ページの会話に番号を付与して取得(stateを跨いで連番を付与)
                index, _dialogue = add_dialogue_indices(session_messages, index)

                # Append dialogue to dict
                session_page_dialogue = {
                    "session_idx": session_idx,
                    "doc_idx": doc_idx,
                    "page_name": page_name,
                    "dialogue": _dialogue,
                    "document_topic": dialogue_plan.topic,
                    "document_name": dialogue_plan.document_name,
                    "state": state,
                }
                # Append dialogue to list
                per_session_page_dialogue.append(session_page_dialogue)

    # ドキュメント名
    document_name = dialogue_plan.document_name

    # ページ名をセッションインデックスに変換するMAP
    global page_to_session_map
    page_to_session_map = {}
    for dialogue in per_session_page_dialogue:
        page_to_session_map[dialogue["page_name"]] = dialogue["session_idx"]

    # ドキュメントのノウハウを対話でアップデート(page_name -> knowhow)
    type1_knowhow_list = update_knowhow_with_dialogue(
        llm_service, document_origin_knowhow_list, per_session_page_dialogue
    )
    # ドキュメントのノウハウをアップデートしなかった対話から得られるノウハウを抽出(pageあり、なし含有)
    # page_reference_knowhowで、page_nameごとに振り分ける(page_name or session_idx -> knowhow)
    type2_knowhow_list = extract_remain_knowhow_from_dialogue(
        llm_service, type1_knowhow_list, per_session_page_dialogue
    )

    if DEBUG:
        # 平文ベースのノウハウを保存(type1)
        for page_name, document_knowhow in type1_knowhow_list.items():

            output_path = os.path.join(
                output_dir, f"{interviewee_name}_{document_name}_{page_name}_knowhow.md"
            )
            # Write to markdown file
            with open(output_path, "w", encoding="utf-8") as f:
                f.write(document_knowhow)
            logger.info("Saved knowhow: %s", output_path)

        # 平文ベースのノウハウを保存(type2)
        for session_idx, document_knowhows in type2_knowhow_list.items():

            output_path = os.path.join(
                output_dir,
                f"{interviewee_name}_{document_name}_対話{session_idx}_knowhow.md",
            )
            # Write to markdown file
            with open(output_path, "w", encoding="utf-8") as f:
                f.write(document_knowhows)
            logger.info("Saved knowhow: %s", output_path)

    # UI用フォーマットに変換(type1/ページありのみ)(index -> knowhow)
    type1_ui_format = extract_knowhow_ui_structure(
        llm_service, interviewee_name, document_name, type1_knowhow_list, "type1"
    )

    # UI用フォーマットに変換(type2/ページ有無あり)(index -> knowhow)
    type2_ui_format = extract_knowhow_ui_structure(
        llm_service, interviewee_name, document_name, type2_knowhow_list, "type2"
    )  # 中では、ページごとでなくセッションごととして扱わせる

    # ページに紐づくノウハウ
    page_reference_knowhow = {}
    for key, value in zip(
        list(type1_knowhow_list.keys()) + list(type2_knowhow_list.keys()),
        type1_ui_format + type2_ui_format,
    ):
        if isinstance(key, str) and "p." in key:
            if key in page_reference_knowhow:
                if isinstance(page_reference_knowhow[key], list):
                    page_reference_knowhow[key].append(value)
                else:
                    page_reference_knowhow[key] = [page_reference_knowhow[key], value]
            else:
                page_reference_knowhow[key] = [value]

    # ページに紐づかないノウハウ
    relevant_knowhow = {}
    for key, value in zip(list(type2_knowhow_list.keys()), type2_ui_format):
        if isinstance(key, int):
            if key in relevant_knowhow:
                if isinstance(relevant_knowhow[key], list):
                    relevant_knowhow[key].append(value)
                else:
                    relevant_knowhow[key] = [relevant_knowhow[key], value]
            else:
                relevant_knowhow[key] = [value]

    # UI用ノウハウを保存
    knowledgeData = {"documents": {}}
    for page_number, ts_knowhows in page_reference_knowhow.items():
        if document_name not in knowledgeData["documents"]:
            knowledgeData["documents"] = {document_name: {"pages": {}}}
        if page_number not in knowledgeData["documents"][document_name]["pages"]:
            knowledgeData["documents"][document_name]["pages"][page_number] = {
                "image": _get_image_path_of_page(
                    session_data, int(page_number.replace("p.", ""))
                ),
                "knowledge": [],
            }
        # コードブロックを取り除く
        for res in ts_knowhows:
            json_format = re.sub(r"`{3}json", "", res).strip()
            json_format = re.sub(r"`{3}$", "", json_format).strip()
            try:
                for knowhow in json.loads(json_format):
                    knowledgeData["documents"][document_name]["pages"][page_number][
                        "knowledge"
                    ].append(knowhow)
            except json.JSONDecodeError as e:
                print(json_format)
                print(str(e))

    # UI用ノウハウを保存
    for ts_knowhows in relevant_knowhow.values():
        if len(ts_knowhows) == 0:
            continue
        if "関連ノウハウ" not in knowledgeData["documents"][document_name]["pages"]:
            knowledgeData["documents"][document_name]["pages"]["関連ノウハウ"] = {
                "knowledge": []
            }
        for res in ts_knowhows:
            # コードブロックを取り除く
            json_format = re.sub(r"`{3}json", "", res).strip()
            json_format = re.sub(r"`{3}$", "", json_format).strip()
            try:
                for knowhow in json.loads(json_format):
                    knowledgeData["documents"][document_name]["pages"]["関連ノウハウ"][
                        "knowledge"
                    ].append(knowhow)
            except json.JSONDecodeError as e:
                print(json_format)
                print(str(e))

    # ページ順に並べる
    related_pages = {}
    if "関連ノウハウ" in knowledgeData["documents"][document_name]["pages"]:
        related_pages = knowledgeData["documents"][document_name]["pages"].pop(
            "関連ノウハウ"
        )
    sorted_pages = dict(
        sorted(
            knowledgeData["documents"][document_name]["pages"].items(),
            key=lambda x: int(x[0][2:]),  # "p.数字" の数字部分を整数に変換
        )
    )
    knowledgeData["documents"][document_name]["pages"] = sorted_pages
    if related_pages != {}:
        knowledgeData["documents"][document_name]["pages"][
            "関連ノウハウ"
        ] = related_pages

    return knowledgeData


def main(llm_service, session_data_paths: list[str], output_path: str) -> bool:
    try:
        knowledgeData_all = {"documents": {}}
        # 各セッションデータを読み込み、ノウハウを抽出
        for session_data_path in session_data_paths:
            # パスにファイルが存在しなければスキップ
            if not os.path.exists(session_data_path):
                logger.error(f"File not found: {session_data_path}")
                continue

            # セッションデータを読み込む
            with open(session_data_path, encoding="utf-8") as f:
                session_data = json.load(f)

            # nameが存在しないものはスキップ
            if "name" in session_data:
                # 完了セッションは抽出対象、ないものはスキップ
                finished_session_idx = (
                    SessionData(**session_data).next_active_session_idx - 1
                )
                if finished_session_idx < 0:
                    logger.info(f"Session data is not completed: {session_data_path}")
                    continue

                # 共通ドキュメントは抽出対象外(2025/05/30時点)
                if (
                    session_data["dialogue_plan"]["document_name"]
                    in EXCLUDE_COMMON_DOCUMENT_NAMES
                ):
                    logger.info(
                        f"Skipping common document: {session_data['dialogue_plan']['document_name']}"
                    )
                    continue
                knowledge_data = extract_knowhow_from_session_result_as_action_json(
                    llm_service=llm_service,
                    session_data=session_data,
                    finished_session_idx=finished_session_idx,
                )
                knowledgeData_all["documents"][
                    next(iter(knowledge_data["documents"]))
                ] = knowledge_data["documents"][next(iter(knowledge_data["documents"]))]

        # 指定のファイル名で保存
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(json.dumps(knowledgeData_all, ensure_ascii=False, indent=4))
        logger.info("Saved knowhow: %s", output_path)
        return True

    except Exception as e:
        logger.error(f"Error processing session data: {e}")
        return False


if __name__ == "__main__":
    # ノウハウ抽出
    # - セッションごとに、ページごとのノウハウを抽出する。
    # - セッションごとのページに対する会話の中には複数のノウハウ（トピック）が含まれる場合があり、それらはsession_dataのtopic_based_knowhow_listに
    #   整理されているので、リストにあるトピックに関するノウハウを会話から順番に抽出する。

    import argparse

    parser = argparse.ArgumentParser(description="Run dialogue for knowledge transfer")
    parser.add_argument(
        "--session_data_path",
        type=str,
        nargs="+",  # 1つ以上の引数を受け取る
        help="Paths to save the session data JSON files",
    )
    parser.add_argument(
        "--output_path",
        type=str,
        required=False,
        default="./knowhow_extraction_result.json",
        help="Path to save the output JSON file",
    )
    args = parser.parse_args()
    # LLM Serviceの初期化
    llm_service = LLMServiceAdapter(
        AnthropicBedrock(
            aws_region=os.getenv("AWS_CLAUDE_REGION"),
            timeout=180.0,
        )
    )
    # ローカルへのキャッシュサービスを有効化
    cache_service = LocalCache(cache_dir="llm_cache")
    # キャッシュの設定
    llm_service = CacheDecorator_v2(llm_service, cache_service, verbose=True)
    # メイン処理実行
    main(
        llm_service,
        session_data_paths=args.session_data_path,
        output_path=args.output_path,
    )
