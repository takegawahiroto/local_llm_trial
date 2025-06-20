import os
import time
from datetime import datetime
from pathlib import Path

import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from tool_llms import ToolLLM, ToolLLMFactory

from knowledge_transfer.document_processor.evaluation.score_evaluator import (
    LLMScoreEvaluator,
    ScoreEvaluationCriteria,
    ScoreEvaluationInput,
)
from knowledge_transfer.utils.logger import get_logger

load_dotenv()
logger = get_logger(__name__)


def prepare_evaluation_inputs(context_path: str) -> list[ScoreEvaluationInput]:
    # Load YAML
    with open(context_path) as f:
        data = yaml.safe_load(f)

    evaluation_inputs = []

    # Process each knowledge extraction section
    for section in data["step_results"]["3.knowledge_modification"]:
        image_path = section["input_param"]["image_path"]

        knowledge_text = []
        for topic_data in section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            knowledge_text.append(f"トピック: {topic}")

            for item in topic_data["内容"]:
                if "知識" in item:
                    knowledge_text.append(f"- {item['知識']}")

        evaluation_inputs.append(
            ScoreEvaluationInput(text="\n".join(knowledge_text), image_path=image_path)
        )

    return evaluation_inputs


def create_evaluation_criteria() -> list[ScoreEvaluationCriteria]:
    """評価基準を定義"""
    return [
        ScoreEvaluationCriteria(
            name="網羅性",
            description="資料から重要なノウハウ情報を漏れなく抽出できているか",
            scale=(0, 10),
            scoring_guide={
                0: "重要なノウハウ情報のほとんどが抽出できていない",
                3: "重要なノウハウ情報の大部分が抽出できていない",
                5: "重要なノウハウ情報の一部が抽出できていない",
                8: "重要なノウハウ情報のほとんどが抽出できている",
                10: "重要なノウハウ情報が完全に抽出できている",
            },
        ),
        ScoreEvaluationCriteria(
            name="正確性",
            description="資料に記載されている内容のみを忠実に抽出できているか（過剰な補完や解釈がないか）",
            scale=(0, 10),
            scoring_guide={
                0: "資料にない情報が多く含まれており、著しく不正確",
                3: "資料にない情報が複数含まれており、不正確",
                5: "一部に資料にない情報や解釈が含まれている",
                8: "ほぼ資料に忠実だが、わずかな補完がある",
                10: "資料に完全に忠実で、余計な補完や解釈が一切ない",
            },
        ),
    ]


def setup_llm_client(
    timeout: float = 180.0, max_retries: int = 1, use_cache: bool = True
) -> ToolLLM:
    """LLMクライアントを設定"""
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=timeout,
    )
    cache_save_dir = os.getenv("CLAUDE_CACHE_DIR") if use_cache else None
    cache_load_dir = os.getenv("CLAUDE_CACHE_DIR") if use_cache else None
    return ToolLLMFactory.generate(
        client,
        max_retries=max_retries,
        cache_save_dir=cache_save_dir,
        cache_load_dir=cache_load_dir,
        logger=logger,
    )


def main(context_path: str, result_save_dir: str):
    # 評価に使用するLLMの設定
    system_prompt_template = """
    以下の評価基準に基づいて、与えられたテキストと画像から抽出されたノウハウを評価してください。

    {context}

    評価結果は必ず以下のJSON形式で出力してください。他の文章は一切含めないでください:
    ```json
    {{
        "score": <0から10までの整数値を入力>,
        "explanation": "<評価理由を具体的に説明>"
    }}
    ```

    注意:
    - scoreは必ず0から10の整数値を入力してください
    - explanationは具体的な評価理由を日本語で説明してください
    - 上記のJSON形式以外の出力は避けてください
    """

    evaluator = LLMScoreEvaluator(
        llm=setup_llm_client(timeout=60.0, max_retries=1, use_cache=True),
        system_prompt_template=system_prompt_template,
        model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
        max_tokens=4096,
    )
    criteria = create_evaluation_criteria()

    # 評価結果を保存するディレクトリの作成
    save_dir = Path(result_save_dir)
    save_dir.mkdir(parents=True, exist_ok=True)

    # 各コンテキストの評価
    all_results = []
    evaluation_inputs = prepare_evaluation_inputs(context_path)
    for i, input_data in enumerate(evaluation_inputs):
        print(f"Evaluating context {i+1}/{len(evaluation_inputs)}...")
        results = evaluator.evaluate_multiple_criteria(input_data, criteria)
        evaluation_result = {
            "text": input_data.text,
            "image_path": input_data.image_path,
            "evaluations": [
                {"criteria": c.name, "score": r.score, "explanation": r.explanation}
                for c, r in zip(criteria, results)
            ],
        }
        all_results.append(evaluation_result)

    # 結果の保存
    timestamp = datetime.now().strftime("%Y%m%d_%H%M")
    context_name = Path(context_path).stem
    save_path = save_dir / f"{context_name}_evaluation_{timestamp}.yaml"
    with open(save_path, "w") as f:
        yaml.dump(all_results, f, allow_unicode=True)

    print(f"Evaluation results saved to {save_path}")


if __name__ == "__main__":
    context_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/contexts/ギヤの基礎_test_20241126_0107.yaml"  # 評価対象のコンテキストファイル
    result_save_dir = "/home/ec2-user/toyota-knowledge-transfer-algo/data/evaluation"  # 評価結果の保存先

    start_time = time.time()
    main(context_path, result_save_dir)
    end_time = time.time()
    elapsed_time = end_time - start_time
    print(f"処理時間: {elapsed_time:.2f}秒")
