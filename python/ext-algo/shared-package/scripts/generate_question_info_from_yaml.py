"""
QuestionInfoをyamlファイルから作成する

コマンドライン引数を指定して実行する場合の例：
```bash
python generate_question_info_from_yaml.py \
    --topic "ギヤの基礎" \
    --document_name "giya" \
    --yaml_path "data/context/giya.yaml"

"""

import yaml
from pydantic import ValidationError

from knowledge_transfer import (
    DocumentBasedQuestion,
    KnowledgeItem,
    PersonaQuestion,
    QuestionInfo,
)


def generate_questions(
    yaml_path: str,
    pages: list[int] | None = None,
    persona_questions: list[PersonaQuestion] | None = None,
    topic: str = "",
    document_name: str = "",
    pages_per_session: int | None = None,
) -> QuestionInfo:
    with open(yaml_path) as f:
        data = yaml.safe_load(f)

    questions = []
    knowledge_items = []
    persona_questions = persona_questions or []

    # Extract questions and knowledge from specified pages
    page_results = data["step_results"]["5.question_generation"]
    knowhow_results = data["step_results"]["3.knowledge_modification"]

    # If pages is None, include all pages
    if pages is None:
        pages = [page_result["page_numbers"][0] for page_result in page_results]

    for page_result in page_results:
        page_num = page_result["page_numbers"][0]
        if page_num not in pages:
            continue

        # Extract questions
        for q in page_result["data"]["作成者への質問"]:
            try:
                session_idx = None
                if pages_per_session and pages:
                    page_order = pages.index(
                        page_num
                    )  # Get the index of current page in the ordered list
                    session_idx = page_order // pages_per_session

                question = DocumentBasedQuestion(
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


def main(
    topic: str,
    document_name: str,
    yaml_path: str,
    json_save_path: str | None = None,
    page_numbers: list[int] | None = None,
):
    if json_save_path:
        output_path = json_save_path
    else:
        # Replace .yaml with .json if yaml_path ends with .yaml
        if yaml_path.endswith(".yaml"):
            output_path = yaml_path.replace(".yaml", ".json")
        else:
            raise ValueError("yaml_path must end with .yaml")

    # presetとなるPersonaQuestionをハードコード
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

    # yamlファイルからQuestionInfoを作成
    question_info = generate_questions(
        yaml_path=yaml_path,
        pages=page_numbers,
        persona_questions=[persona_q1, persona_q2, persona_q3],
        topic=topic,
        document_name=document_name,
        pages_per_session=1,
    )

    question_info.to_json(output_path, by_alias=False)
    check_question_info(output_path)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Generate question info from YAML file"
    )
    parser.add_argument(
        "--topic", type=str, required=True, help="Topic for the questions"
    )
    parser.add_argument(
        "--document_name", type=str, required=True, help="Name of the document"
    )
    parser.add_argument(
        "--yaml_path", type=str, required=True, help="Path to the YAML file"
    )
    parser.add_argument(
        "--page_numbers",
        type=int,
        nargs="+",
        help="List of page numbers to process",
    )

    args = parser.parse_args()

    main(
        topic=args.topic,
        document_name=args.document_name,
        yaml_path=args.yaml_path,
        page_numbers=args.page_numbers,
    )
