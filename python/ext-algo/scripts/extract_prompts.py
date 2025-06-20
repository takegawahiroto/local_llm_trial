#!/usr/bin/env python3
"""
プロンプトファイルからTemplateベースのプロンプトを抽出してCSVに出力するスクリプト
"""

import ast
import csv
import os
import re
from pathlib import Path
from typing import Any


def extract_template_variables(template_string: str) -> list[str]:
    """Templateの変数（${variable}）を抽出"""
    pattern = r"\$\{([^}]+)\}"
    return list(set(re.findall(pattern, template_string)))


def clean_prompt_text(text: str) -> str:
    """プロンプトテキストをクリーンアップ（改行を適切に処理）"""
    # 連続する改行を2つまでに制限
    text = re.sub(r"\n{3,}", "\n\n", text)
    # 先頭と末尾の空白を削除
    text = text.strip()
    # CSVで表示しやすいように長い文字列は改行を保持
    return text


def extract_prompts_from_file(file_path: Path) -> list[dict[str, Any]]:
    """単一のPythonファイルからプロンプトを抽出"""
    prompts = []

    try:
        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()

        # ASTを使ってPythonファイルを解析
        tree = ast.parse(content)

        for node in ast.walk(tree):
            if isinstance(node, ast.Assign):
                # 代入文を確認
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        var_name = target.id

                        # Templateの作成を確認
                        if isinstance(node.value, ast.Call):
                            if (
                                isinstance(node.value.func, ast.Name)
                                and node.value.func.id == "Template"
                            ):

                                # Template の引数を取得
                                if node.value.args and isinstance(
                                    node.value.args[0], ast.Constant
                                ):
                                    template_content = node.value.args[0].value
                                    variables = extract_template_variables(
                                        template_content
                                    )

                                    # プロンプト内容の最初の100文字を要約として表示
                                    content_preview = (
                                        clean_prompt_text(template_content)[
                                            :100
                                        ].replace("\n", " ")
                                        + "..."
                                    )

                                    prompts.append(
                                        {
                                            "file": file_path.name,
                                            "variable_name": var_name,
                                            "content_preview": content_preview,
                                            "variables": ", ".join(sorted(variables)),
                                            "variable_count": len(variables),
                                            "content_length": len(template_content),
                                            "line_count": template_content.count("\n")
                                            + 1,
                                            "template_content": clean_prompt_text(
                                                template_content
                                            ),
                                        }
                                    )

    except Exception as e:
        print(f"Error processing {file_path}: {e}")

    return prompts


def extract_all_prompts_from_directory(directory_path: Path) -> list[dict[str, Any]]:
    """ディレクトリ内のすべての.pyファイルからプロンプトを抽出"""
    all_prompts = []

    # .pyファイルを再帰的に検索
    for py_file in directory_path.rglob("*.py"):
        # __pycache__ ディレクトリをスキップ
        if "__pycache__" in str(py_file):
            continue

        print(f"Processing: {py_file}")
        prompts = extract_prompts_from_file(py_file)
        all_prompts.extend(prompts)

    return all_prompts


def save_to_csv(prompts: list[dict[str, Any]], output_file: str) -> None:
    """プロンプトデータをCSVファイルに保存"""
    if not prompts:
        print("No prompts found to export.")
        return

    # 2つのCSVファイルを作成：要約版と詳細版
    summary_fieldnames = [
        "file",
        "variable_name",
        "content_preview",
        "variables",
        "variable_count",
        "content_length",
        "line_count",
    ]

    detailed_fieldnames = [
        "file",
        "variable_name",
        "variables",
        "variable_count",
        "content_length",
        "line_count",
        "template_content",
    ]

    # 要約版CSV
    summary_file = output_file.replace(".csv", "_summary.csv")
    with open(summary_file, "w", newline="", encoding="utf-8-sig") as csvfile:
        writer = csv.DictWriter(csvfile, fieldnames=summary_fieldnames)
        writer.writeheader()
        for prompt in prompts:
            row = {k: v for k, v in prompt.items() if k in summary_fieldnames}
            writer.writerow(row)

    # 詳細版CSV
    detailed_file = output_file.replace(".csv", "_detailed.csv")
    with open(detailed_file, "w", newline="", encoding="utf-8-sig") as csvfile:
        writer = csv.DictWriter(csvfile, fieldnames=detailed_fieldnames)
        writer.writeheader()
        for prompt in prompts:
            row = {k: v for k, v in prompt.items() if k in detailed_fieldnames}
            writer.writerow(row)

    print(f"Exported {len(prompts)} prompts to:")
    print(f"  - Summary: {summary_file}")
    print(f"  - Detailed: {detailed_file}")


def generate_summary_stats(prompts: list[dict[str, Any]]) -> None:
    """プロンプト統計の要約を表示"""
    if not prompts:
        return

    total_prompts = len(prompts)
    files_with_prompts = len(set(p["file"] for p in prompts))
    total_variables = sum(p["variable_count"] for p in prompts)
    total_content_length = sum(p["content_length"] for p in prompts)

    print("\n=== Prompt Extraction Summary ===")
    print(f"Total prompts found: {total_prompts}")
    print(f"Files with prompts: {files_with_prompts}")
    print(f"Total variables: {total_variables}")
    print(f"Average variables per prompt: {total_variables / total_prompts:.1f}")
    print(f"Total content length: {total_content_length:,} characters")
    print(
        f"Average content length: {total_content_length / total_prompts:.0f} characters"
    )

    # 最も変数が多いプロンプト
    max_vars_prompt = max(prompts, key=lambda x: x["variable_count"])
    print(
        f"Most variables: {max_vars_prompt['variable_name']} ({max_vars_prompt['variable_count']} vars)"
    )

    # 最も長いプロンプト
    longest_prompt = max(prompts, key=lambda x: x["content_length"])
    print(
        f"Longest prompt: {longest_prompt['variable_name']} ({longest_prompt['content_length']:,} chars)"
    )

    # ファイル別のプロンプト数
    print("\n=== Prompts by File ===")
    file_counts = {}
    for prompt in prompts:
        file_counts[prompt["file"]] = file_counts.get(prompt["file"], 0) + 1

    for file_name, count in sorted(
        file_counts.items(), key=lambda x: x[1], reverse=True
    ):
        print(f"{file_name}: {count} prompts")


def main() -> None:
    # プロンプトディレクトリのパス
    prompts_dir = Path("knowledge_transfer/dialogue_runner/state_impl/prompts")

    if not prompts_dir.exists():
        print(f"Error: Directory {prompts_dir} does not exist.")
        return

    print(f"Extracting prompts from: {prompts_dir}")

    # プロンプトを抽出
    all_prompts = extract_all_prompts_from_directory(prompts_dir)

    # 統計を表示
    generate_summary_stats(all_prompts)

    # CSVに保存
    output_file = "prompts_extraction.csv"
    save_to_csv(all_prompts, output_file)

    print(f"\nDone! Check the generated CSV files for team review.")
    print(
        "The summary CSV is perfect for Excel viewing, while the detailed CSV contains full prompt content."
    )


if __name__ == "__main__":
    main()
