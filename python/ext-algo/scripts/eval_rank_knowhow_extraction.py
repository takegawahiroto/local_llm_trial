import os
import time
from datetime import datetime
from pathlib import Path

import yaml
from anthropic import AnthropicBedrock
from dotenv import load_dotenv
from tool_llms import ToolLLM, ToolLLMFactory

from knowledge_transfer.document_processor.evaluation.rank_evaluator import (
    CompareEvaluationCriteria,
    CompareEvaluationInput,
    LLMCompareEvaluator,
)
from knowledge_transfer.utils.logger import get_logger

load_dotenv()
logger = get_logger(__name__)


def prepare_evaluation_inputs_same_file(
    context_path: str,
) -> list[CompareEvaluationInput]:
    """同じファイル内の異なるステップの知識抽出結果を比較評価するための入力を準備"""
    evaluation_inputs = []

    # 各コンテキストファイルからデータを読み込む
    with open(context_path) as f:
        contexts_data = yaml.safe_load(f)

    for section_idx, section in enumerate(
        contexts_data["step_results"]["3.knowledge_modification"]
    ):
        image_path = section["input_param"]["image_path"]

        # 各ステップの結果を収集
        texts = []

        # 2.knowledge_extractionの結果を取得
        extraction_section = contexts_data["step_results"]["2.knowledge_extraction"][
            section_idx
        ]
        extraction_text = []
        for topic_data in extraction_section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            extraction_text.append(f"トピック: {topic}")
            for item in topic_data["内容"]:
                if "知識" in item:
                    extraction_text.append(f"- {item['知識']}")
        texts.append("\n".join(extraction_text))

        # 3.knowledge_modificationの結果を取得
        modification_section = contexts_data["step_results"][
            "3.knowledge_modification"
        ][section_idx]
        modification_text = []
        for topic_data in modification_section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            modification_text.append(f"トピック: {topic}")
            for item in topic_data["内容"]:
                if "知識" in item:
                    modification_text.append(f"- {item['知識']}")
        texts.append("\n".join(modification_text))

        evaluation_inputs.append(
            CompareEvaluationInput(texts=texts, image_path=image_path)
        )

    return evaluation_inputs


def prepare_evaluation_inputs_baseline(
    context_path: str, context_path_baseline: str
) -> list[CompareEvaluationInput]:
    """異なるファイル内の知識抽出結果を比較評価するための入力を準備"""
    evaluation_inputs = []

    # 各コンテキストファイルからデータを読み込む
    with open(context_path) as f:
        contexts_data = yaml.safe_load(f)
    with open(context_path_baseline) as f:
        contexts_data_baseline = yaml.safe_load(f)

    for section_idx, section in enumerate(
        contexts_data["step_results"]["3.knowledge_modification"]
    ):
        image_path = section["input_param"]["image_path"]

        # 各ステップの結果を収集
        texts = []

        # 2.knowledge_extractionの結果を取得
        extraction_section = contexts_data_baseline["step_results"][
            "2.knowledge_extraction"
        ][section_idx]
        extraction_text = []
        for topic_data in extraction_section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            extraction_text.append(f"トピック: {topic}")
            for item in topic_data["内容"]:
                if "知識" in item:
                    extraction_text.append(f"- {item['知識']}")
        texts.append("\n".join(extraction_text))

        # 3.knowledge_modificationの結果を取得
        modification_section = contexts_data["step_results"][
            "3.knowledge_modification"
        ][section_idx]
        modification_text = []
        for topic_data in modification_section["data"]["抽出された知識"]:
            topic = topic_data["トピック"]
            modification_text.append(f"トピック: {topic}")
            for item in topic_data["内容"]:
                if "知識" in item:
                    modification_text.append(f"- {item['知識']}")
        texts.append("\n".join(modification_text))

        evaluation_inputs.append(
            CompareEvaluationInput(texts=texts, image_path=image_path)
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
        # CompareEvaluationCriteria(
        #     name="明瞭性",
        #     description="抽出されたノウハウが明確で理解しやすい形で表現されているか。用語や表現が適切で、読者にとって分かりやすい記述になっているかを評価してください。",
        # ),
        # CompareEvaluationCriteria(
        #     name="凝縮度",
        #     description="原資料の要点を適切に凝縮し、箇条書きとして最適な粒度でまとめられているか。冗長な説明を避け、簡潔かつ効果的に情報が整理されているかを評価してください。",
        # ),
    ]


def aggregate_evaluation_results(result_path: str):
    """評価結果を集計"""
    # 集計結果を格納する辞書
    aggregated_results = {
        "網羅性": {"first_rank_count_by_algo": [0, 0]},  # アルゴリズム1,2のfirst rank数
        "正確性": {"first_rank_count_by_algo": [0, 0]},  # アルゴリズム1,2のfirst rank数
    }

    # 1つのファイルから評価結果を集計
    with open(result_path) as f:
        results = yaml.safe_load(f)

    # 各ページの評価結果について集計
    for page_result in results:
        for evaluation in page_result["evaluations"]:
            criteria = evaluation["criteria"]
            if criteria in aggregated_results:
                # 各アルゴリズムについてrank=1の個数をカウント
                for algo_idx, rank in enumerate(evaluation["ranks"]):
                    if rank == 1:
                        aggregated_results[criteria]["first_rank_count_by_algo"][
                            algo_idx
                        ] += 1

    # 集計結果を保存
    summary_path = result_path.replace(".yaml", "_summary.yaml")
    with open(summary_path, "w") as f:
        yaml.dump(aggregated_results, f, allow_unicode=True)

    return aggregated_results


SYSTEM_PROMPT_TEMPLATE = """
あなたは知識抽出の品質評価に熟練した公平な評価者です。
以下の画像と2つのAIアシスタントによる知識抽出結果を注意深く分析し、客観的な評価を行ってください。

評価の際は以下の点に注意してください:
- 抽出結果の提示順序によるバイアスを排除し、純粋に内容の質で判断してください
- 回答の長さは評価に影響させないでください
- アルゴリズムの名前や番号による先入観を持たないでください

評価は以下の評価基準に基づいて行ってください:
{context}

評価結果は必ず以下のJSON形式で出力してください。他の文章は一切含めないでください:
```json
{{
    "ranks": [<各アルゴリズムの順位を表す整数値の配列>],
    "explanation": "<評価基準に基づいた具体的な判断理由を1-2文で説明>"
}}
```

注意:
- ranksは1から始まる順位を表す整数値の配列です
- 同順位は許可されません
- explanationは評価基準に基づいた具体的な理由を含めてください
- 上記のJSON形式以外の出力は避けてください
"""


def main(context_paths: list[str], result_save_dir: str, swap_order: bool = False):
    # 評価に使用するLLMの設定
    evaluator = LLMCompareEvaluator(
        llm=setup_llm_client(timeout=60.0, max_retries=1, use_cache=True),
        system_prompt_template=SYSTEM_PROMPT_TEMPLATE,
        model=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
        max_tokens=4096,
    )

    # 評価基準の作成
    criteria = create_evaluation_criteria()

    # 評価結果を保存するディレクトリの作成
    save_dir = Path(result_save_dir)
    save_dir.mkdir(parents=True, exist_ok=True)

    # 各コンテキストの評価
    all_results = []
    if len(context_paths) == 1:
        evaluation_inputs = prepare_evaluation_inputs_same_file(context_paths[0])
    else:
        evaluation_inputs = prepare_evaluation_inputs_baseline(
            context_path=context_paths[0], context_path_baseline=context_paths[1]
        )

    if swap_order:
        for eval_input in evaluation_inputs:
            eval_input.texts = eval_input.texts[::-1]

    for i, input_data in enumerate(evaluation_inputs):
        print(f"Evaluating context {i+1}/{len(evaluation_inputs)}...")
        results = evaluator.evaluate_multiple_criteria(input_data, criteria)
        evaluation_result = {
            "texts": input_data.texts,
            "image_path": input_data.image_path,
            "evaluations": [
                {"criteria": c.name, "ranks": r.ranks, "explanation": r.explanation}
                for c, r in zip(criteria, results)
            ],
        }
        all_results.append(evaluation_result)

    # 結果の保存
    timestamp = datetime.now().strftime("%Y%m%d_%H%M")
    context_name = Path(context_paths[0]).stem
    swap_suffix = "_swapped" if swap_order else ""
    save_path = save_dir / f"{context_name}_comparison{swap_suffix}_{timestamp}.yaml"
    with open(save_path, "w") as f:
        yaml.dump(all_results, f, allow_unicode=True)

    print(f"Comparison results saved to {save_path}")
    aggregate_evaluation_results(str(save_path))


if __name__ == "__main__":
    result_save_dir = "/home/ec2-user/toyota-knowledge-transfer-algo/data/evaluation_202412"  # 評価結果の保存先
    context_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/report_202412/【2】ねじ締結/context.yaml"  # 評価対象のコンテキストファイル

    # 実行
    start_time = time.time()
    main([context_path], result_save_dir, swap_order=True)
    end_time = time.time()
    elapsed_time = end_time - start_time
    print(f"処理時間: {elapsed_time:.2f}秒")
