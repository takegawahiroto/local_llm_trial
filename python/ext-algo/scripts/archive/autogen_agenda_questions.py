from typing import Any

import yaml
from pydantic import BaseModel

from knowledge_transfer.dialogue.question import (
    KnowledgeGroup,
    PersonaQuestion,
    Question,
    QuestionInfo,
    QuestionList,
)


class GeneratedQuestion(BaseModel):
    id: str
    question: Question
    page_name: str | None = None
    score: float = 0.0


def generate_questions(yaml_path: str, pages: list[int]) -> list[GeneratedQuestion]:
    # Load YAML data
    with open(yaml_path) as f:
        data = yaml.safe_load(f)

    questions = []
    question_id = 1

    # Extract questions from specified pages
    page_results = data["step_results"]["4.question_generation"]
    for page_result in page_results:
        page_num = page_result["page_numbers"][0]
        if page_num not in pages:
            continue

        for q in page_result["data"]["作成者への質問"]:
            # Create Question object
            question = Question(
                category=q.get("カテゴリ", ""),
                knowledge_content=q.get("ノウハウ内容", ""),
                unclear_points=q.get("不明点", ""),
                hypothetical_answer=q.get("仮説的な回答", ""),
                current_understanding=q.get("現在の理解", ""),
                purpose=q.get("目的", ""),
                document_relevance=q.get("資料との関連", ""),
                question_content=q.get("質問内容", ""),
            )

            # Create GeneratedQuestion with page number
            questions.append(
                GeneratedQuestion(
                    id=f"Q{question_id:02d}",
                    question=question,
                    page_name=f"p.{page_num}",
                )
            )
            question_id += 1

    return questions


def rerank_questions(questions: list[GeneratedQuestion]) -> list[GeneratedQuestion]:
    # TODO: Implement LLM-based reranking
    # This would involve calling an LLM to score each question
    # For now, return as-is
    return questions


def create_question_info(
    questions: list[GeneratedQuestion],
    persona_questions: list[PersonaQuestion],
    topic: str,
    goals: list[str],
    document_name: str,
) -> QuestionInfo:
    # Group questions by page_name
    questions_by_page = {}
    for q in questions:
        if q.page_name not in questions_by_page:
            questions_by_page[q.page_name] = []
        questions_by_page[q.page_name].append(q)

    # Create QuestionList for each page
    question_lists = []
    for page_name, page_questions in questions_by_page.items():
        question_list = QuestionList(
            content=[q.question for q in page_questions],
            page_name=page_name,
            is_linked_to_document=True,
            additional_goal=goals,
        )
        question_lists.append(question_list)

    return QuestionInfo(
        q_list=question_lists,
        persona_q_list=persona_questions,
        topic=topic,
        document_name=document_name,
    )


def check_question_info(file_path: str):
    question_info = QuestionInfo.from_json(file_path)
    print(question_info)
    print(question_info.q_list[1].content[0].to_text())


def main():
    # topic = "ギヤの基礎"
    # document_name = "ギヤの基礎"
    # goals = [
    #     "新入社員が一目見た時に理解できるノウハウが獲得できている",
    #     "熟練社員特有の知識が得られており、マニュアルから学びづらいノウハウが獲得できている",
    # ]
    # yaml_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ギヤの基礎_20241105_1128.yaml"
    # pages = [3, 4, 5]  # Example pages

    topic = "エンジンマウント"
    document_name = "ゴムの実務演習 防振ゴム（エンジンマウント）"
    goals = [
        "新入社員が一目見た時に理解できるノウハウが獲得できている",
        "熟練社員特有の知識が得られており、マニュアルから学びづらいノウハウが獲得できている",
    ]
    yaml_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ねじ締結_20241106_0324.yaml"
    pages = [42, 43, 44, 45]

    persona_q1 = PersonaQuestion(
        question="お名前はなんとお呼びすればよろしいでしょうか？",
        key="name",
        extract_info="対話相手の名前",
    )
    persona_q2 = PersonaQuestion(
        question="具体的な質問に入る前に、どのような部署で、どのようなお仕事をされてきたのか教えて欲しい",
        key="profile",
        extract_info="対話相手の部署や仕事内容",
    )
    persona_q3 = PersonaQuestion(
        question="特にどの分野・技術に詳しいのかを知りたい",
        key="skill",
        extract_info="対話相手の技術分野",
    )

    questions = generate_questions(yaml_path, pages)
    questions = rerank_questions(questions)

    # Print question IDs and content for review
    for q in questions:
        print(f"{q.id}: {q.question.question_content}")

    # Create QuestionInfo object
    question_info = create_question_info(
        questions=questions,
        persona_questions=[persona_q1, persona_q2, persona_q3],
        topic=topic,
        goals=goals,
        document_name=document_name,
    )

    # Save to JSON if needed
    output_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/dialogues/question_list/auto_generated_questions.json"
    question_info.to_json(output_path, by_alias=False)
    check_question_info(output_path)


if __name__ == "__main__":
    main()
