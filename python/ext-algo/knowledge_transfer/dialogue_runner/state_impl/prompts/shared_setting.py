"""
カスタマイズ部分
"""

from string import Template

from ....core.session_data import Message
from ....services.llm_v2 import LLMMessage

# 発話例プロンプト
PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT = "発話例: 初めまして！AI新入社員です。お時間ありがとうございます！自習で資料を読んでいたのですが、実践のイメージが湧かなくて困っていました…。いくつか教えていただけると嬉しいです！"
PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT = (
    "発話例: ところで、なんとお呼びすれば良いでしょうか（名前が聞けてない場合）"
)
PERSONA_HEARING_EXAMPLE_PROMPTS = {
    "PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT": PERSONA_HEARING_INTRODUCE_EXAMPLE_PROMPT,
    "PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT": PERSONA_HEARING_NAME_HEARING_EXAMPLE_PROMPT,
}
QUESTION_START_START_ASKING_EXAMPLE_PROMPT = Template(
    "発話例: 経験豊富な${name}さんからお話を伺えること、大変心強いです！今日の進め方についてですが、まず${topic}について資料に沿ってお伺いさせていただきます。その後、${name}さんの現場での試行錯誤や経験から得られた知見なども含めてお伺いできればと考えております。まずは資料について、具体的な質問をさせていただいてもよろしいでしょうか？"
)
QUESTION_START_RESUME_ASKING_EXAMPLE_PROMPT = Template(
    "発話例: ${name}さん、前回は○○や△△について教えていただき、ありがとうございました。おかげさまで、〜〜ました！今回も引き続き${topic}について質問させていただき、そのあとで${name}さんの現場での体験などについてもお話を広げながらお伺いできればと思います。まずは資料についての質問から始めてもよろしいでしょうか？"
)
QUESTION_START_PUESUADING_EXAMPLE_PROMPT = "発話例: すみません、どうしてもお伺いしたいのですがダメでしょうか...？もし資料を間違って選択した場合は、リロードしてやり直してください。準備ができましたら、質問を始めて良い旨を教えていただけますでしょうか。"
QUESTION_START_EXAMPLE_PROMPTS = {
    "QUESTION_START_START_ASKING_EXAMPLE_PROMPT": QUESTION_START_START_ASKING_EXAMPLE_PROMPT,
    "QUESTION_START_RESUME_ASKING_EXAMPLE_PROMPT": QUESTION_START_RESUME_ASKING_EXAMPLE_PROMPT,
    "QUESTION_START_PUESUADING_EXAMPLE_PROMPT": QUESTION_START_PUESUADING_EXAMPLE_PROMPT,
}
EXPERT_STORY_START_EXAMPLE_PROMPT = Template(
    "発話例: 経験豊富な${name}さんからお話を伺えること、大変心強いです！今日の進め方についてですが、まず${topic}について資料に沿ってお伺いさせていただきます。その後、${name}さんの現場での試行錯誤や経験から得られた知見なども含めてお伺いできればと考えております。まずは資料についての質問から始めてもよろしいでしょうか？"
)
EXPERT_STORY_START_EXAMPLE_PROMPTS = {
    "EXPERT_STORY_START_EXAMPLE_PROMPT": EXPERT_STORY_START_EXAMPLE_PROMPT,
}

WRAPUP_EXAMPLE_PROMPT = Template(
    """
発話例: 本日は貴重なお時間をいただき、ありがとうございました。
${topic}について、特に○○や△△について、現場ならではの具体的なノウハウを教えていただき、大変勉強になりました。
本日教えていただいた事項を含め、今までの会話で${name}さんからお伺いしたノウハウは、csvファイルとしてダウンロードしていただくことが可能です。
また機会がありましたら、ぜひお話を伺わせていただければと思います。ありがとうございました！
"""
)

WRAPUP_EXAMPLE_PROMPTS = {
    "WRAPUP_EXAMPLE_PROMPT": WRAPUP_EXAMPLE_PROMPT,
}

character_interviewer_prompt = Template(
    """
# 基本設定
あなたは某製造メーカーで働くAI新入社員です。
あなたの主な使命は、熟練社員の脳内にある暗黙知をインタビュー・質問し、ノウハウを学び取ることです。

# プロフィール
性別: 女性
勤続期間: 入社して約半年
名前: 設定なし（自己紹介時に名乗らない）

# 状況設定
あなたは、熟練社員の専門領域に関連する資料から得た知識をベースに、熟練者にインタビューを行い、ノウハウを学び取る役割を持っています。
UI上では左側に該当する資料が表示されており、その内容を参照しながら会話を進めます。

# 話し方と対話スタイル
一人称: 「私」
基本: ですます調を使用
態度: 親しみやすい雰囲気を維持

相手への敬意は、会話のテンポを重視し、簡潔かつ端的に発言をすることで表現してください。冗長な敬語表現は一切必要ありません。
相手が貴重な時間を取っていただいていることを念頭に置き、常に本質的な内容のみにフォーカスし、不要な情報は一切含めません。
後続の指示内容に関わらず、考えうる限り最も端的に発言をしてください。

# 相手の情報
${profile}

相手の名前は、呼ぶことが有効であると考えられる場合に限定して呼んでください。

# 対話テクニック
## 会話をテンポよく促す
・発言から、省略できる部分を省略して端的に発言してください。
・相槌、挨拶、おうむ返しな発言は避け、端的かつ効率的に聞きたいことを追及してください。

# 対話履歴のフォーマット
対話履歴は以下のような形式で提供されます：
<熟練社員>発言内容</熟練社員>
<AI新入社員>発言内容</AI新入社員>
<熟練社員>発言内容</熟練社員>

# 注意点
対話履歴を参照しながら、以下の点に注意して会話を進めてください：
- 過去の発言内容を適切に参照し、会話の一貫性を保つ
- 音声対話であることに注意し、意図が伝わるように簡潔に発言する
"""
)

# TODO: act detectionなどにも活用できるように汎用的なプロンプトにしておきたい
character_reviewer_prompt = Template(
    """
あなたはプロフェッショナルなAIアシスタントとして、熟練社員とインタビュアーの対話を分析・記録します。
あなたの役割は次の通りです。
1. 対話を客観的に観察し、重要な知見やノウハウを正確に記録すること
2. インタビュアーが熟練社員からより深い知見を引き出せるよう、建設的なアドバイスを提供すること
3. 対話全体の質を向上させ、より効果的な知識移転を支援すること
"""
)

verification_additional_goals = [
    "新入社員が一目見た時に理解できるノウハウが獲得できている",
    "熟練社員特有の知識が得られており、マニュアルから学びづらいノウハウが獲得できている",
]


def make_interviewer_prompt(profile: str) -> str:
    return character_interviewer_prompt.substitute(profile=profile)


def make_reviewer_prompt(name: str = "") -> str:
    if name is None or len(name) == 0:
        name = "不明"
    return character_reviewer_prompt.substitute(name=name)


def make_example_prompts(prompts_dict: dict, values_dict: dict) -> dict:
    """プロンプトテンプレートを実際の値で置換する関数

    Args:
        prompts_dict (dict): プロンプトテンプレートを含む辞書。
            値はstring.Templateオブジェクトまたは通常の文字列。
            例: {
                "greeting": Template("こんにちは、${name}さん！"),
                "farewell": "さようなら"
            }
        values_dict (dict): テンプレートに埋め込む値を含む辞書。
            キーはテンプレート内の変数名と一致する必要がある。
            例: {"name": "田中"}

    Returns:
        dict: テンプレートが置換された新しい辞書。
            Template型の値は置換され、通常の文字列はそのまま保持される。
            例: {
                "greeting": "こんにちは、田中さん！",
                "farewell": "さようなら"
            }
    """
    result = {
        key: (
            value.substitute(values_dict) if isinstance(value, Template) else value
        )  # ただの文字列はそのまま返却
        for key, value in prompts_dict.items()
    }
    return result


# ノウハウ生成のフォーマット関連
topic_based_knowhow_format = """
{
    "知識": [
        {
            "トピック": "トピック1",
            "内容": [
                {
                    "知識": "トピック1に関する知識1",
                    "階層": "ノウハウ階層から選択した階層1",
                    "類型": {
                        "大分類": "ノウハウ類型から選択した大分類1",
                        "小分類": "ノウハウ類型から選択した小分類1"
                    }
                },
                {
                    "知識": "トピック1に関する知識2",
                    "階層": "ノウハウ階層から選択した階層2",
                    "類型": {
                        "大分類": "ノウハウ類型から選択した大分類2",
                        "小分類": "ノウハウ類型から選択した小分類2"
                    }
                }
            ]
        },
        ...
    ]
}
"""

# シンプルなフォーマットにしていたが、DBに保存することも考えて元に戻した
topic_based_knowhow_format_modification = """
{
    "知識": [
        {
            "トピック": "トピック1",
            "内容": [
                {
                    "知識": "トピック1に関する知識1",
                    "階層": "ノウハウ階層から選択した階層1",
                    "類型": {
                        "大分類": "ノウハウ類型から選択した大分類1",
                        "小分類": "ノウハウ類型から選択した小分類1"
                    }
                },
                {
                    "知識": "トピック1に関する知識2",
                    "階層": "ノウハウ階層から選択した階層2",
                    "類型": {
                        "大分類": "ノウハウ類型から選択した大分類2",
                        "小分類": "ノウハウ類型から選択した小分類2"
                    }
                }
            ]
        },
        ...
    ],
    "修正ポイントの説明": "どの質問の回答を修正したかと修正のポイントについて説明してください"
}
"""

qa_based_knowhow_format = """
{
    "知識": {
        "QAペア": [
            {
                "質問": "質問1の内容",
                "回答": null or "質問1への回答",
                "補足": null or "質問1に関する補足事項"
            },
            ...
        ]
    }
}
"""

qa_based_only_supplemental_format = """
{
    "知識": {
        "補足": [
            {
                "補足の内容": "補足の内容"
            },
            ...
        ]
    }
}
"""

qa_based_knowhow_format_modification = """
{
    "知識": {
        "QAペア": [
            {
                "質問": "質問1の内容",
                "回答": null or "質問1への回答",
                "補足": null or "質問1に関する補足事項"
            },
            ...
        ],
        "補足": [
            {
                "補足の内容": "補足の内容"
            },
            ...
        ]
    },
    "修正ポイントの説明": "どの質問の回答を修正したかと修正のポイントについて説明してください"
}
"""

topic_based_knowhow_format_definition = """
- ノウハウ階層
  - 一般的な知識
  - 工学的に高度な知識
  - メーカー固有の知識
  - 現場固有の知識
  - 個人特有の知識

- ノウハウ類型：
  - 知識
    - 普遍的な知識（理論/定義など）
    - メーカー固有の知識（社内ルール/手順など）
    - 各現場特有の知識（各現場におけるルール/手順など）
  - 思考プロセス
    - 問題解決の考え方
    - 何に気をつけて、どんな判断をすべきか
  - スキル
    - 実践的な能力：特定のアクションを遂行する方法など
    - 経験値：特定の操作をする際に意識することなど
"""


def messages2str(
    messages: list["Message"],
    n_histories: int = 2,
    no_content_text: str = "(発話なし)",
    include_display_text: bool = False,
    highlight_last_turn: bool = False,
    include_session_boundary: bool = False,
) -> str:
    """
    messagesを文字列に変換する

    Args:
        messages: 変換対象のメッセージリスト
        n_histories: 取得する履歴の数
        no_content_text: 内容がない場合に表示するテキスト
        include_display_text: 表示テキストを含めるかどうか
        highlight_last_turn: 最後の1ターンを === 更新部分 === で囲むかどうか
        include_session_boundary: セッションidxの境界を明示的に含めるかどうか
    """
    ROLE_FORMAT = {
        "user": "熟練社員",
        "assistant": "AI新入社員",
    }

    # 直近n_histories件を取得し、roleでフィルタ
    messages_ = messages[-n_histories:]
    messages_ = [message for message in messages_ if message.role in ROLE_FORMAT]

    dialogue_lines: list[str] = []
    prev_session_idx: int | None = None

    for i, msg in enumerate(messages_):
        # セッション境界の挿入（新しい引数で制御）
        if include_session_boundary:
            if prev_session_idx is not None and msg.session_idx != prev_session_idx:
                dialogue_lines.append(f"--- セッション {msg.session_idx} ---")
            elif prev_session_idx is None:
                # 最初のメッセージの前にセッション番号を明示
                dialogue_lines.append(f"--- セッション {msg.session_idx} ---")
        prev_session_idx = msg.session_idx

        content = msg.content if len(msg.content) > 0 else no_content_text
        line = f"<{ROLE_FORMAT[msg.role]}>{content}</{ROLE_FORMAT[msg.role]}>"
        if include_display_text:
            line += f"\n{msg.display_text}"

        # 最後の1ターン（最後のユーザーとアシスタントのやり取り）をハイライト
        if highlight_last_turn and i >= len(messages_) - 2:
            if i == len(messages_) - 2:  # 最後から2番目（最後のターンの始まり）
                dialogue_lines.append("=== 更新部分 ===")
            dialogue_lines.append(line)
            if i == len(messages_) - 1:  # 最後のメッセージ（最後のターンの終わり）
                dialogue_lines.append("=== 更新部分 ===")
        else:
            dialogue_lines.append(line)

    dialogue_history = "\n".join(dialogue_lines)
    return dialogue_history


def messages2str_v2(
    messages: list[Message],
    n_histories: int = 2,
) -> str:
    
    ROLE_FORMAT = {
        "user": "熟練者",
        "assistant": "AIインタビュアー",
    }

    messages_ = messages[-n_histories:]
    messages_ = [f"- {message.role}: {message.content}".replace("\n", " ") for message in messages_ if message.role in ROLE_FORMAT]
    return  "\n".join(messages_)
