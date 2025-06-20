"""
実験用に選定された質問リストからQuestionInfoを生成する
"""

import argparse
from datetime import datetime
from pathlib import Path

import pandas as pd

from knowledge_transfer.dialogue.question import (
    KnowledgeItem,
    PersonaQuestion,
    Question,
    QuestionInfo,
)
from knowledge_transfer.document_reader.interfaces.document_knowhow_extractor import (
    DocumentKnowhow,
)


def create_question_info_from_csv(
    csv_path: str, topic: str, document_name: str
) -> QuestionInfo:
    """CSVファイルから質問リストを作成する

    Args:
        csv_path: 入力CSVファイルのパス
        topic: 対話のトピック
        document_name: 対象資料名

    Returns:
        QuestionInfo: 質問情報
    """
    # CSVファイルを読み込む
    df = pd.read_csv(csv_path)

    # 質問リストを作成
    questions = []
    for _, row in df.iterrows():
        try:
            question = Question(
                purpose=row["質問の目的"],
                content=row["質問内容"],
                page_name=row["ページ"],
                session_idx=row["セッションID"],
                category=row["知識類型"] if pd.notna(row["知識類型"]) else None,
                knowledge_content=(
                    row["関連するノウハウ"]
                    if pd.notna(row["関連するノウハウ"])
                    else None
                ),
                unclear_points=(
                    row["資料からは不明瞭な点"]
                    if pd.notna(row["資料からは不明瞭な点"])
                    else None
                ),
                hypothetical_answer=(
                    row["資料内容から推測した仮説的回答"]
                    if pd.notna(row["資料内容から推測した仮説的回答"])
                    else None
                ),
                current_understanding=(
                    row["資料内容を踏まえた現在の理解"]
                    if pd.notna(row["資料内容を踏まえた現在の理解"])
                    else None
                ),
                document_relevance=(
                    row["資料の趣旨と質問の関連"]
                    if pd.notna(row["資料の趣旨と質問の関連"])
                    else None
                ),
            )
            questions.append(question)
        except Exception as e:
            print(f"Failed to create question from row: {row}")
            print(f"Error: {str(e)}")

    # ペルソナ質問を作成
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

    # QuestionInfoを作成して返す
    return QuestionInfo(
        questions=questions,
        persona_questions=[persona_q1, persona_q2, persona_q3],
        knowledge_items=[],
        topic=topic,
        document_name=document_name,
    )


def add_knowhow_items_to_question_info(question_info: QuestionInfo, json_path: str):
    """
    DocumentKnowhowのJSONファイルからKnowledgeItemを作成し、QuestionInfoに追加する

    Args:
        json_path (str): DocumentKnowhowのJSONファイルパス
    """
    # DocumentKnowhowのJSONファイルを読み込む
    doc_knowhow = DocumentKnowhow.from_json_file(json_path)

    # KnowledgeItemのリストを作成
    knowledge_items = []
    for item in doc_knowhow.knowhow_items:
        knowledge_item = KnowledgeItem(
            content=item.content,
            topic=item.topic,
            page_name=f"p.{str(item.page).zfill(2)}",
        )
        knowledge_items.append(knowledge_item)

    question_info.knowledge_items = knowledge_items
    return question_info


def main():
    parser = argparse.ArgumentParser(
        description="選定された質問リストからQuestionInfoを生成"
    )
    parser.add_argument("csv_path", help="入力CSVファイルのパス")
    parser.add_argument("--topic", required=True, help="対話のトピック")
    parser.add_argument("--document_name", required=True, help="対象資料名")
    parser.add_argument(
        "--knowhow_json_path", required=True, help="DocumentKnowhowのJSONファイルパス"
    )
    args = parser.parse_args()

    # QuestionInfoを作成
    question_info = create_question_info_from_csv(
        args.csv_path,
        args.topic,
        args.document_name,
    )
    question_info = add_knowhow_items_to_question_info(
        question_info, args.knowhow_json_path
    )

    # 出力パスの設定
    output_path = f"{args.csv_path.replace('.csv', '')}_question_info.json"
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)

    # JSONファイルに出力
    question_info.to_json(output_path, by_alias=False)
    print(f"質問リストを {output_path} に出力しました")


if __name__ == "__main__":
    main()
