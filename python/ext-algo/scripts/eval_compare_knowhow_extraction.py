import os
import time
from datetime import datetime
from pathlib import Path

import pandas as pd
import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from pydantic import BaseModel
from tool_llms import ToolLLM, ToolLLMFactory

from knowledge_transfer.document_processor.evaluation.pairwise_evaluator import (
    CompareEvaluationCriteria,
    LLMPairwiseCompareEvaluator,
    PairwiseCompareEvaluationInput,
)
from knowledge_transfer.utils.logger import get_logger

load_dotenv()
logger = get_logger(__name__)


class ContextInput(BaseModel):
    """
    コンテキスト比較データ
    """

    context_path: str
    step_name: str
    label: str


class ContextInputPair(BaseModel):
    """
    pair-wise comparisonの入力データ
    """

    input1: ContextInput
    input2: ContextInput


def page_result_to_text(result: dict) -> str:
    """
    ページの結果をテキストに変換
    """
    texts = []
    for topic_data in result["data"]["抽出された知識"]:
        topic = topic_data["トピック"]
        texts.append(f"トピック: {topic}")
        for item in topic_data["内容"]:
            if "知識" in item:
                texts.append(f"- {item['知識']}")
    return "\n".join(texts)


def prepare_evaluation_inputs(
    context_input_pair: ContextInputPair,
) -> list[PairwiseCompareEvaluationInput]:
    """pair-wise comparisonの入力を準備"""
    evaluation_inputs = []

    # コンテキストファイルからデータを読み込む
    with open(context_input_pair.input1.context_path) as f:
        context_1 = yaml.safe_load(f)
    with open(context_input_pair.input2.context_path) as f:
        context_2 = yaml.safe_load(f)

    # 各ステップの結果を収集
    page_results_1 = context_1["step_results"][context_input_pair.input1.step_name]
    page_results_2 = context_2["step_results"][context_input_pair.input2.step_name]

    if len(page_results_1) != len(page_results_2):
        raise ValueError("ページ数が異なります。")

    for page_result_1, page_result_2 in zip(page_results_1, page_results_2):
        # image_path_1 = page_result_1["input_param"]["image_path"]
        # image_path_2 = page_result_2["input_param"]["image_path"]
        # if image_path_1 != image_path_2:
        #     raise ValueError("ページの画像パスが異なります。")

        image_path_1 = page_result_1.get("input_param", {}).get("image_path")
        image_path_2 = page_result_2.get("input_param", {}).get("image_path")
        image_path = image_path_1 or image_path_2
        if image_path is None:
            raise ValueError("画像パスが取得できません。")

        text_1 = page_result_to_text(page_result_1)
        text_2 = page_result_to_text(page_result_2)

        evaluation_inputs.append(
            PairwiseCompareEvaluationInput(
                text1=text_1, text2=text_2, image_path=image_path
            )
        )

    return evaluation_inputs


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


def create_evaluation_criteria() -> list[CompareEvaluationCriteria]:
    """評価基準を定義"""
    return [
        CompareEvaluationCriteria(
            name="網羅性",
            description="資料から抽出すべき重要なノウハウ情報が漏れなく抽出されているか。特に作業手順、注意点、具体的な数値などの重要な情報の取りこぼしがないかを評価してください。",
        ),
        CompareEvaluationCriteria(
            name="正確性",
            description="資料に明示されている情報のみが抽出されているか。資料に記載のない推測や一般的な知識による補完が含まれていないかを評価してください。余分な情報が少ないものを高く評価してください。",
        ),
    ]


def aggregate_evaluation_results(results: list[dict]) -> dict:
    """評価結果を集計"""
    # 集計結果を格納する辞書
    aggregated_result = {}

    # 各ページの評価結果について集計
    for page_result in results:
        criteria_name = page_result["criteria_name"]
        winner = page_result["winner"]

        if criteria_name not in aggregated_result:
            aggregated_result[criteria_name] = {}

        if winner not in aggregated_result[criteria_name]:
            aggregated_result[criteria_name][winner] = 0

        aggregated_result[criteria_name][winner] += 1

    # 各評価基準ごとにラベルの勝利数を集計
    final_result = {}
    for criteria_name, counts in aggregated_result.items():
        final_result[criteria_name] = {
            "winner_counts": counts,
            "total_evaluations": sum(counts.values()),
        }

    return final_result


def main(context_input_pair: ContextInputPair, save_dir: Path):
    # 評価に使用するLLMの設定
    evaluator = LLMPairwiseCompareEvaluator(
        llm=setup_llm_client(timeout=60.0, max_retries=1, use_cache=True),
        model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
        max_tokens=4096,
    )

    # 評価基準の作成
    criteria = create_evaluation_criteria()

    # 評価結果を保存するディレクトリの作成
    save_dir = Path(result_save_dir)
    save_dir.mkdir(parents=True, exist_ok=True)

    # 各コンテキストの評価
    evaluation_results = []
    evaluation_inputs = prepare_evaluation_inputs(context_input_pair)

    for i, input_data in enumerate(evaluation_inputs):
        logger.info(f"Evaluating context {i+1}/{len(evaluation_inputs)}...")
        results = evaluator.evaluate_multiple_criteria(input_data, criteria)

        evaluation_result = {
            "page_no": input_data.image_path.split("/")[-1].split(".")[0],
            "image_path": input_data.image_path,
            context_input_pair.input1.label: input_data.text1,
            context_input_pair.input2.label: input_data.text2,
        }
        for c, r in zip(criteria, results):
            if r.result.value == "A":
                winner_label = context_input_pair.input1.label
            elif r.result.value == "B":
                winner_label = context_input_pair.input2.label
            else:
                winner_label = "TIE"

            evaluation_result[f"{c.name}_result"] = r.result.value
            evaluation_result[f"{c.name}_explanation"] = r.explanation
            evaluation_result[f"{c.name}_winner"] = winner_label

        evaluation_results.append(evaluation_result)

    # aggregation
    # aggregated_result = aggregate_evaluation_results(evaluation_results)

    # final result
    # final_result = {
    #     "aggregated_result": aggregated_result,
    #     "evaluation_results": evaluation_results,
    # }

    # 結果の保存
    timestamp = datetime.now().strftime("%Y%m%d_%H%M")
    context_name = Path(context_input_pair.input1.context_path).parent.stem
    base_path = save_dir / f"{context_name}_pair-wise_{timestamp}"
    # base_path.mkdir(parents=True, exist_ok=True)

    # 集計結果を含む全体結果をYAML形式で保存
    # yaml_path = base_path.with_suffix(".yaml")
    # with open(yaml_path, "w") as f:
    #     yaml.dump(final_result, f, allow_unicode=True)

    # 各レコードごとの詳細をCSV形式で保存
    df = pd.DataFrame(evaluation_results)
    csv_path = base_path.with_suffix(".csv")
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(csv_path, index=False, encoding="utf-8")
    # logger.info(f"Comparison results saved to {yaml_path} and {csv_path}")


if __name__ == "__main__":
    result_save_dir = "/home/ec2-user/toyota-knowledge-transfer-algo/data/evaluation_202412"  # 評価結果の保存先
    context_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/report_202412/【2】ねじ締結/context_exp.yaml"  # 評価対象のコンテキストファイル

    context_input_pair = ContextInputPair(
        input1=ContextInput(
            context_path=context_path,
            step_name="2.knowledge_extraction",
            label="修正ステップなし",
        ),
        input2=ContextInput(
            context_path=context_path,
            step_name="3.knowledge_modification",
            label="修正ステップあり",
        ),
    )
    logger.info(f"{context_input_pair}")

    # 実行
    start_time = time.time()
    main(context_input_pair, result_save_dir)
    end_time = time.time()
    elapsed_time = end_time - start_time
    logger.info(f"処理時間: {elapsed_time:.2f}秒")

    # swapped version
    context_input_pair = ContextInputPair(
        input1=ContextInput(
            context_path=context_path,
            step_name="3.knowledge_modification",
            label="修正ステップあり",
        ),
        input2=ContextInput(
            context_path=context_path,
            step_name="2.knowledge_extraction",
            label="修正ステップなし",
        ),
    )
    logger.info(f"{context_input_pair}")

    # 実行
    start_time = time.time()
    main(context_input_pair, result_save_dir)
    end_time = time.time()
    elapsed_time = end_time - start_time
    logger.info(f"処理時間: {elapsed_time:.2f}秒")
