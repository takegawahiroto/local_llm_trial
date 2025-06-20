"""
ページごとにノウハウが紐づいたQuestionInfoを作成する
"""

from datetime import datetime

import yaml
from pydantic import ValidationError

from knowledge_transfer.dialogue.question import (
    KnowledgeItem,
    PersonaQuestion,
    Question,
    QuestionInfo,
)


def generate_questions(
    yaml_path: str,
    pages: list[int],
    persona_questions: list[PersonaQuestion],
    topic: str,
    document_name: str,
    pages_per_session: int | None = None,
) -> QuestionInfo:
    with open(yaml_path) as f:
        data = yaml.safe_load(f)

    questions = []
    knowledge_items = []

    # Extract questions and knowledge from specified pages
    page_results = data["step_results"]["5.question_generation"]
    knowhow_results = data["step_results"]["3.knowledge_modification"]

    for page_result in page_results:
        page_num = page_result["page_numbers"][0]
        if page_num not in pages:
            continue

        # Extract questions
        for q in page_result["data"]["作成者への質問"]:
            # Create Question object
            try:
                # Calculate session index based on min page number as offset
                min_page = min(pages)
                session_idx = None
                if pages_per_session:
                    # offset_page = page_num - min_page
                    # session_idx = offset_page // pages_per_session
                    page_order = pages.index(
                        page_num
                    )  # Get the index of current page in the ordered list
                    session_idx = page_order // pages_per_session

                question = Question(
                    purpose=q.get("目的", ""),
                    content=q.get("質問内容", ""),
                    page_name=f"p.{page_num}",
                    category=q.get("カテゴリ", None),
                    knowledge_content=q.get("ノウハウ内容", None),
                    unclear_points=q.get("不明点", None),
                    hypothetical_answer=q.get("仮説的な回答", None),
                    current_understanding=q.get("現在の理解", None),
                    document_relevance=q.get("資料との関連", None),
                    session_idx=session_idx,
                )
                questions.append(question)
            except ValidationError as e:
                print(f"Failed to validate question with error:\n{str(e)}")
                print(
                    f"Question data that failed validation:\n"
                    f"Purpose: {q.get('目的', '')}\n"
                    f"Content: {q.get('質問内容', '')}\n"
                    f"Category: {q.get('カテゴリ', '')}"
                )

        # Extract knowledge for this page
        for knowhow_result in knowhow_results:
            if knowhow_result["page_numbers"][0] == page_num:
                for k in knowhow_result["data"]["抽出された知識"]:
                    for item in k["内容"]:
                        if "知識" in item:
                            knowledge_items.append(
                                KnowledgeItem(
                                    content=item["知識"],
                                    topic=k["トピック"],
                                    page_name=f"p.{page_num}",
                                )
                            )

    return QuestionInfo(
        questions=questions,
        persona_questions=persona_questions,
        knowledge_items=knowledge_items,
        topic=topic,
        document_name=document_name,
    )


def check_question_info(file_path: str):
    question_info = QuestionInfo.from_json(file_path)
    print(question_info)

    # Get questions for first session and first page
    sessions = question_info.get_sessions()
    if sessions:
        first_session = sessions[0]
        pages = question_info.get_page_list(first_session)
        if pages:
            first_page = pages[0]
            questions = question_info.get_questions_by_page(first_session, first_page)
            if questions:
                print(
                    f"\nFirst question from session {first_session}, page {first_page}:"
                )
                print(questions[0].to_text())

    # Print knowledge items for first page
    if pages:
        print(f"\nKnowledge items for page {first_page}:")
        print(question_info.get_knowledge_by_page(first_page, output_type="str"))


def main():
    # topic = "ギヤの基礎"
    # document_name = "ギヤの基礎"
    # goals = [
    #     "新入社員が一目見た時に理解できるノウハウが獲得できている",
    #     "熟練社員特有の知識が得られており、マニュアルから学びづらいノウハウが獲得できている",
    # ]
    # yaml_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ギヤの基礎_test_20241202_0304.yaml"
    # pages = [3, 4, 5, 6, 7, 8, 9, 10]

    # topic = "ねじ締結"
    # document_name = "ねじ締結の基礎"
    # goals = [
    #     "新入社員が一目見た時に理解できるノウハウが獲得できている",
    #     "熟練社員特有の知識が得られており、マニュアルから学びづらいノウハウが獲得できている",
    # ]
    # yaml_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ねじ締結_20241119_0127.yaml"
    # pages = [42, 43, 44, 45, 46, 47, 48, 49, 50]

    topic = "エンジンマウント"
    document_name = "ゴムの実務演習"
    yaml_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/5_EM_test_20250125_1044.yaml"
    page_numbers_1 = [82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96]
    page_numbers_2 = [98, 99, 100, 101, 102, 103, 104, 105, 106]
    pages = page_numbers_1 + page_numbers_2

    persona_q1 = PersonaQuestion(
        question="お名前はなんとお呼びすればよろしいでしょうか？",
        key="name",
        extract_info="対話相手の名前",
        session_idx=0,
    )
    persona_q2 = PersonaQuestion(
        question="具体的な質問に入る前に、どのような部署で、どのようなお仕事をされてきたのか教えて欲しい",
        key="profile",
        extract_info="対話相手の部署や仕事内容",
        session_idx=0,
    )
    persona_q3 = PersonaQuestion(
        question="特にどの分野・技術に詳しいのかを知りたい",
        key="skill",
        extract_info="対話相手の技術分野",
        session_idx=0,
    )

    question_info = generate_questions(
        yaml_path,
        pages,
        [persona_q1, persona_q2, persona_q3],
        topic,
        document_name,
        pages_per_session=1,
    )

    # Save to JSON if needed
    current_time = datetime.now().strftime("%Y%m%d_%H%M")
    output_path = f"/home/ec2-user/toyota-knowledge-transfer-algo/data/dialogues/question_list/{document_name}_{current_time}.json"
    question_info.to_json(output_path, by_alias=False)
    check_question_info(output_path)


if __name__ == "__main__":
    main()
