from pathlib import Path

import pandas as pd

from knowledge_transfer.dialogue.question import QuestionInfo


def export_questions_to_csv(json_path: str, output_path: str):
    """
    QuestionInfoのJSONファイルから質問リストをCSVファイルに出力する

    Args:
        json_path: QuestionInfo JSONファイルのパス
        output_path: 出力するCSVファイルのパス
    """
    # JSONファイルからQuestionInfoをロード
    question_info = QuestionInfo.from_json(json_path)

    # 質問リストをDataFrameに変換
    questions_data = []
    for q in question_info.questions:
        questions_data.append(
            {
                "ページ": q.page_name,
                "セッションID": q.session_idx,
                "目的": q.purpose,
                "質問内容": q.content,
                "カテゴリ": q.category,
                "関連するノウハウ": q.knowledge_content,
                "不明点": q.unclear_points,
                "仮説的回答": q.hypothetical_answer,
                "現在の理解": q.current_understanding,
                "資料との関連": q.document_relevance,
            }
        )

    df = pd.DataFrame(questions_data)

    # ページ名でソート
    df.sort_values(by=["ページ", "セッションID"], inplace=True)

    # CSVファイルに出力
    df.to_csv(output_path, index=False, encoding="utf-8")


def main():
    import argparse

    # コマンドライン引数の設定
    parser = argparse.ArgumentParser(description="質問リストをCSVに変換")
    parser.add_argument("json_path", help="入力JSONファイルのパス")
    args = parser.parse_args()

    # 出力パスの設定 (.jsonを.csvに置換)
    output_path = args.json_path.replace(".json", ".csv")

    # 出力ディレクトリの作成
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)

    # CSVファイルの出力
    export_questions_to_csv(args.json_path, output_path)
    print(f"質問リストを {output_path} に出力しました")


if __name__ == "__main__":
    main()
