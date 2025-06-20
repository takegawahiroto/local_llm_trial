"""
ラベリング済みのCSVファイルから質問リストを作成する
"""

from datetime import datetime
from pathlib import Path

import pandas as pd

from knowledge_transfer.dialogue.question import Question, QuestionInfo


def import_questions_from_csv(
    csv_path: str,
    base_question_info_path: str,
    label_column_name: str = "label",
    label_value: int = 1,
) -> QuestionInfo:
    """
    ラベリング済みのCSVファイルからQuestionInfoを作成する

    Args:
        csv_path: 入力CSVファイルのパス
        base_question_info_path: ベースとなるQuestionInfoのJSONファイルパス
        label_column_name: ラベルの列名
        label_value: 抽出するラベルの値

    Returns:
        QuestionInfo: 質問情報
    """
    # ベースとなるQuestionInfoを読み込む
    base_question_info = QuestionInfo.from_json(base_question_info_path)

    # CSVファイルを読み込む
    df = pd.read_csv(csv_path)

    # ラベル1の行のみを抽出
    df_selected = df[df[label_column_name] == label_value]
    print(f"ラベル{label_value}の行数: {len(df_selected)}")

    # 質問リストを作成
    questions = []
    for _, row in df_selected.iterrows():
        try:
            question = Question(
                purpose=row["目的"],
                content=row["質問内容"],
                page_name=row["ページ"],
                session_idx=row["セッションID"],
                category=row["カテゴリ"] if pd.notna(row["カテゴリ"]) else None,
                knowledge_content=(
                    row["関連するノウハウ"]
                    if pd.notna(row["関連するノウハウ"])
                    else None
                ),
                unclear_points=row["不明点"] if pd.notna(row["不明点"]) else None,
                hypothetical_answer=(
                    row["仮説的回答"] if pd.notna(row["仮説的回答"]) else None
                ),
                current_understanding=(
                    row["現在の理解"] if pd.notna(row["現在の理解"]) else None
                ),
                document_relevance=(
                    row["資料との関連"] if pd.notna(row["資料との関連"]) else None
                ),
            )
            questions.append(question)
        except Exception as e:
            print(f"Failed to create question from row: {row}")
            print(f"Error: {str(e)}")

    # 質問リストだけを更新したQuestionInfoを作成して返す
    return QuestionInfo(
        questions=questions,
        persona_questions=base_question_info.persona_questions,
        knowledge_items=base_question_info.knowledge_items,
        topic=base_question_info.topic,
        document_name=base_question_info.document_name,
    )


def main():
    import argparse

    parser = argparse.ArgumentParser(
        description="ラベリング済みCSVから質問リストを作成"
    )
    parser.add_argument("csv_path", help="入力CSVファイルのパス")
    parser.add_argument(
        "base_question_info_path", help="ベースとなるQuestionInfoのJSONファイルパス"
    )
    parser.add_argument("--label_column_name", help="ラベルの列名", default="label")
    parser.add_argument("--label_value", help="ラベルの値", default=1)
    args = parser.parse_args()

    # QuestionInfoを作成
    question_info = import_questions_from_csv(
        args.csv_path,
        args.base_question_info_path,
        label_column_name=args.label_column_name,
        label_value=args.label_value,
    )

    # 出力パスの設定
    current_time = datetime.now().strftime("%Y%m%d_%H%M")
    output_path = f"data/dialogues/question_list/{question_info.document_name}_filtered_{current_time}.json"
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)

    # JSONファイルに出力
    question_info.to_json(output_path, by_alias=False)
    print(f"質問リストを {output_path} に出力しました")


if __name__ == "__main__":
    main()
