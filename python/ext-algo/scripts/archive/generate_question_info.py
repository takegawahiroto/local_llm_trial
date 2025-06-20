"""
質問リストを作成する
TODO: 質問の選定まで含めて自動化したい
"""

from knowledge_transfer.dialogue.question import (
    PersonaQuestion,
    Question,
    QuestionInfo,
    QuestionList,
)


def main(file_path: str):
    question_0 = Question(
        purpose="熟練社員が答えやすいように、広い質問から実施し、ざっくばらんにノウハウエピソードを語ってもらう",
        question_content="ネジ締結について、重要な知識や考え方、スキルについて教えて欲しい",
    )

    question_1 = Question(
        category="思考プロセス",
        knowledge_content="締結断面チェック時の注意点",
        unclear_points="実際の設計・製造プロセスにおいて、これらのチェック項目をどのような順序で、どの程度の厳密さで確認しているのか。",
        hypothetical_answer="安全性に直結する項目（例：ねじの掛り代、座面面圧）が最優先され、その後で品質や耐久性に関わる項目がチェックされると推測される。",
        current_understanding="資料では6つのチェック項目が列挙されているが、優先順位は明示されていない。全ての項目が同等に重要と推測される。",
        purpose="締結断面チェックの効率的な実施方法と、各チェック項目の重要度を理解する",
        document_relevance="資料の主要テーマである「締結断面の設計と確認ポイント」に直接関連し、実践的な適用方法を探る",
        question_content="締結断面チェックの各項目（ねじの掛り代、不完全ねじ部の干渉など）の優先順位はありますか？",
    )
    question_2 = Question(
        category="思考プロセス",
        knowledge_content="ボルト締結部の設計における最適な寸法や形状の決定",
        unclear_points="実際の設計プロセスで、これらのチェック項目をどのように優先順位付けし、最適化しているのか",
        hypothetical_answer="安全性に直結する項目（ねじの掛り代、座面面圧など）を最優先とし、その上で製品の要求仕様（軽量化、コストなど）に応じて他の項目を最適化していると推測される",
        current_understanding="各チェック項目は安全性や機能性を確保するために重要だが、設計上の制約（スペース、重量など）との兼ね合いで最適化が必要",
        purpose="ボルト締結部の設計プロセスにおける意思決定の基準と、トレードオフの解決方法を理解する",
        document_relevance="資料の主要テーマである「ボルト締結部の力学的特性」と「締結断面の設計と確認ポイント」に関連し、実際の設計プロセスでの応用を探る",
        question_content="締結断面チェックの各項目（a〜j）は、設計段階でどのように最適化されていますか？特に、相反する要求（例：強度と軽量化）がある場合、どのような考え方で優先順位を決定していますか？",
    )

    persona_q1 = PersonaQuestion(
        question="お名前はなんとお呼びすればよろしいでしょうか？",
        key="name",
        extract_info="対話相手の名前",
    )
    # persona_q2 = PersonaQuestion(
    #     question="具体的な質問に入る前に、どのような部署で、どのようなお仕事をされてきたのか教えて欲しい",
    #     key="profile",
    #     extract_info="対話相手の部署や仕事内容",
    # )
    # persona_q3 = PersonaQuestion(
    #     question="特にどの分野・技術に詳しいのかを知りたい",
    #     key="skill",
    #     extract_info="対話相手の技術分野",
    # )
    additional_goals = [
        "新入社員が一目見た時に理解できるノウハウが獲得できている",
        "熟練社員特有の知識が得られており、マニュアルから学びづらいノウハウが獲得できている",
    ]

    question_list_0 = QuestionList(
        content=[question_0],
        page_name=None,
        is_linked_to_document=False,
        additional_goal=additional_goals,
    )
    question_list_1 = QuestionList(
        content=[question_1, question_2],
        page_name="p.43",
        is_linked_to_document=True,
        additional_goal=additional_goals,
    )
    question_info = QuestionInfo(
        q_list=[
            question_list_0,
            question_list_1,
        ],
        persona_q_list=[
            persona_q1,
            # persona_q2,
            # persona_q3
        ],
        topic="ネジ締結のコツ",
        document_name="ネジ締結の基礎",
    )
    question_info.to_json(file_path, by_alias=False)


def check_question_info(file_path: str):
    question_info = QuestionInfo.from_json(file_path)
    print(question_info)


if __name__ == "__main__":
    file_path = "data/dialogues/question_list/question_info_20241101.json"
    main(file_path)
    check_question_info(file_path)
