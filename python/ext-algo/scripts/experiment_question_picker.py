import argparse
import json
import os
from pathlib import Path

import pandas as pd
from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer.dialogue.question import Question
from knowledge_transfer.dialogue_planner.providers.planner import LLMQuestionPicker
from knowledge_transfer.services.cache_decorator import CacheDecorator
from knowledge_transfer.services.llm_v2 import LLMServiceAdapter


def main():
    # Load environment variables
    load_dotenv()

    # claude 3.5 sonnet client
    client = AnthropicBedrock(aws_region=os.getenv("AWS_CLAUDE_REGION"), timeout=60.0)
    model_name = os.getenv("AWS_CLAUDE_MODEL_SONNET")

    llm_service = LLMServiceAdapter(client)
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache")

    parser = argparse.ArgumentParser(
        description="Pick and reorder important questions from a question list"
    )
    parser.add_argument(
        "--questions",
        type=str,
        required=True,
        help="Path to questions JSON file",
    )
    parser.add_argument(
        "--num_questions",
        "-n",
        type=int,
        default=10,
        required=True,
        help="Number of questions to pick",
    )
    args = parser.parse_args()

    # Load questions
    with open(args.questions, "r", encoding="utf-8") as f:
        questions_data = json.load(f)
        questions = [Question.model_validate(q) for q in questions_data]

    # Initialize question picker
    question_picker = LLMQuestionPicker(
        llm_service=llm_service,
        model_name=model_name,
    )

    # Pick and reorder questions
    selected_questions = question_picker.pick_questions(
        questions=questions, n_questions=args.num_questions
    )

    # Save results as JSON
    output_json_path = Path(args.questions).parent / "selected_questions.json"
    output_json_path.parent.mkdir(parents=True, exist_ok=True)

    with open(output_json_path, "w", encoding="utf-8") as f:
        json.dump(
            [q.model_dump() for q in selected_questions],
            f,
            ensure_ascii=False,
            indent=2,
        )

    # Save results as CSV
    output_csv_path = Path(args.questions).parent / "selected_questions.csv"
    questions_data = []
    for q in selected_questions:
        questions_data.append(
            {
                "セッションID": q.session_idx,
                "ページ": q.page_name,
                "質問の目的": q.purpose,
                "質問内容": q.content,
                "関連するノウハウ": q.knowledge_content,
                "知識類型": q.category,
                "資料からは不明瞭な点": q.unclear_points,
                "資料内容から推測した仮説的回答": q.hypothetical_answer,
                "資料内容を踏まえた現在の理解": q.current_understanding,
                "資料の趣旨と質問の関連": q.document_relevance,
                "選択理由": q.reason,
            }
        )

    df = pd.DataFrame(questions_data)
    df.sort_values(by=["ページ", "セッションID"], inplace=True)
    df.to_csv(output_csv_path, index=False, encoding="utf-8")
    print(f"質問リストを {output_csv_path} に出力しました")


if __name__ == "__main__":
    main()
