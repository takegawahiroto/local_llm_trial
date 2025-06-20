import argparse
import json
import sys
from pathlib import Path
from typing import Any

import japanize_matplotlib
import matplotlib.pyplot as plt
import numpy as np

from knowledge_transfer.core.session_data import SessionData


def load_session_data_from_directory(directory_path: str) -> list[SessionData]:
    """指定されたディレクトリからSessionDataのリストを読み込む"""
    directory = Path(directory_path)
    if not directory.exists():
        raise FileNotFoundError(f"Directory {directory_path} does not exist.")

    session_data_list: list[SessionData] = []

    # ディレクトリ内のすべての.jsonファイルを探索
    for json_file in directory.glob("**/*.json"):
        try:
            with open(json_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                session_data = SessionData(**data)
                session_data_list.append(session_data)
                print(f"Loaded session data from {json_file}")
        except Exception as e:
            print(f"Warning: Failed to parse session data from {json_file}: {e}")
            continue

    return session_data_list


def analyze_slow_responses(
    session_data_list: list[SessionData], threshold_seconds: float = 30.0
) -> list[dict[str, Any]]:
    """
    応答時間が長かったメッセージとその前のassistantメッセージを分析する

    Args:
        session_data_list: SessionDataのリスト
        threshold_seconds: 応答時間の閾値（秒）

    Returns:
        分析結果のリスト
    """
    analysis_results = []

    for session_data in session_data_list:
        messages = session_data.messages
        session_name = getattr(session_data, "name", "Unknown")

        for i, message in enumerate(messages):
            # userメッセージで、total_turn_timeが閾値を超える場合
            if (
                message.role == "user"
                and message.total_turn_time is not None
                and message.total_turn_time > threshold_seconds
            ):

                # 前のメッセージを探す
                prev_assistant_message = None
                for j in range(i - 1, -1, -1):
                    if messages[j].role == "assistant":
                        # session_idxが同じかチェック
                        if messages[j].session_idx == message.session_idx:
                            prev_assistant_message = messages[j]
                            break
                        else:
                            # session_idxが異なる場合は分析対象外
                            break

                # 前のassistantメッセージが見つかった場合のみ分析対象とする
                if prev_assistant_message is not None:
                    analysis_results.append(
                        {
                            "session_name": session_name,
                            "session_idx": message.session_idx,
                            "doc_idx": message.doc_idx,
                            "q_idx": message.q_idx,
                            "user_response_time": message.total_turn_time,
                            "user_message": message.content,
                            "assistant_question": prev_assistant_message.content,
                            "assistant_display_text": prev_assistant_message.display_text,
                            "message_time": message.time,
                            "state": message.state,
                        }
                    )

    # 応答時間の降順でソート
    analysis_results.sort(key=lambda x: x["user_response_time"], reverse=True)

    return analysis_results


def create_analysis_plots(
    analysis_results: list[dict[str, Any]], output_dir: Path
) -> list[str]:
    """分析結果のプロットを生成し、ファイルパスのリストを返す"""
    if not analysis_results:
        return []
    plot_paths = []

    # 1. 応答時間の分布ヒストグラム
    plt.figure(figsize=(12, 6))
    response_times = [result["user_response_time"] for result in analysis_results]

    plt.subplot(1, 2, 1)
    plt.hist(response_times, bins=30, alpha=0.7, color="skyblue", edgecolor="black")
    plt.xlabel("Response Time (seconds)")
    plt.ylabel("Frequency")
    plt.title("Distribution of Response Times")
    plt.grid(True, alpha=0.3)

    plt.subplot(1, 2, 2)
    plt.boxplot(response_times)
    plt.ylabel("Response Time (seconds)")
    plt.title("Response Time Box Plot")
    plt.grid(True, alpha=0.3)

    plt.tight_layout()
    hist_path = output_dir / "response_time_distribution.png"
    plt.savefig(hist_path, dpi=300, bbox_inches="tight")
    plt.close()
    plot_paths.append(str(hist_path.relative_to(output_dir)))

    # 2. セッション別応答時間の比較
    session_stats: dict[str, list[float]] = {}
    for result in analysis_results:
        session_name = result["session_name"]
        if session_name not in session_stats:
            session_stats[session_name] = []
        session_stats[session_name].append(result["user_response_time"])

    plt.figure(figsize=(12, 8))
    session_names = list(session_stats.keys())
    session_times = [session_stats[name] for name in session_names]

    # Box plot
    plt.subplot(2, 1, 1)
    bp = plt.boxplot(session_times, tick_labels=session_names, patch_artist=True)
    colors = plt.cm.Set3(np.linspace(0, 1, len(session_names)))
    for patch, color in zip(bp["boxes"], colors):
        patch.set_facecolor(color)
    plt.ylabel("Response Time (seconds)")
    plt.title("Response Time by Session")
    plt.xticks(rotation=45)
    plt.grid(True, alpha=0.3)

    # Bar plot (平均値)
    plt.subplot(2, 1, 2)
    avg_times = [np.mean(times) for times in session_times]
    bars = plt.bar(session_names, avg_times, color=colors, alpha=0.7, edgecolor="black")
    plt.ylabel("Average Response Time (seconds)")
    plt.title("Average Response Time by Session")
    plt.xticks(rotation=45)
    plt.grid(True, alpha=0.3)

    # 値をバーの上に表示
    for bar, avg_time in zip(bars, avg_times):
        plt.text(
            bar.get_x() + bar.get_width() / 2,
            bar.get_height() + 1,
            f"{avg_time:.1f}s",
            ha="center",
            va="bottom",
        )

    plt.tight_layout()
    session_path = output_dir / "response_time_by_session.png"
    plt.savefig(session_path, dpi=300, bbox_inches="tight")
    plt.close()
    plot_paths.append(str(session_path.relative_to(output_dir)))

    # 3. 時系列プロット（時刻別の応答時間）
    plt.figure(figsize=(14, 8))

    # 時刻をdatetimeに変換
    from datetime import datetime

    times = []
    response_times_ordered = []
    session_colors = {}
    color_palette = plt.cm.Set1(np.linspace(0, 1, len(session_names)))

    for i, session_name in enumerate(session_names):
        session_colors[session_name] = color_palette[i]

    for result in analysis_results:
        try:
            # 時刻文字列をパース（例: "2025-05-26 16:24:15+0900"）
            time_str = result["message_time"]
            if "+" in time_str:
                time_str = time_str.split("+")[0]  # タイムゾーン情報を除去
            dt = datetime.strptime(time_str, "%Y-%m-%d %H:%M:%S")
            times.append(dt)
            response_times_ordered.append(result["user_response_time"])
        except ValueError:
            continue

    if times:
        # セッション別に色分けしてプロット
        for session_name in session_names:
            session_times = []
            session_response_times = []
            for result in analysis_results:
                if result["session_name"] == session_name:
                    try:
                        time_str = result["message_time"]
                        if "+" in time_str:
                            time_str = time_str.split("+")[0]
                        dt = datetime.strptime(time_str, "%Y-%m-%d %H:%M:%S")
                        session_times.append(dt)
                        session_response_times.append(result["user_response_time"])
                    except ValueError:
                        continue

            if session_times:
                plt.scatter(
                    session_times,
                    session_response_times,
                    label=session_name,
                    color=session_colors[session_name],
                    alpha=0.7,
                    s=50,
                )

    plt.xlabel("Time")
    plt.ylabel("Response Time (seconds)")
    plt.title("Response Time Over Time")
    plt.legend()
    plt.xticks(rotation=45)
    plt.grid(True, alpha=0.3)
    plt.tight_layout()

    timeline_path = output_dir / "response_time_timeline.png"
    plt.savefig(timeline_path, dpi=300, bbox_inches="tight")
    plt.close()
    plot_paths.append(str(timeline_path.relative_to(output_dir)))

    # 4. 応答時間と質問長の関係
    plt.figure(figsize=(10, 6))
    question_lengths = [
        len(result["assistant_question"]) for result in analysis_results
    ]
    response_times = [result["user_response_time"] for result in analysis_results]

    plt.scatter(question_lengths, response_times, alpha=0.6, color="coral")
    plt.xlabel("Question Length (characters)")
    plt.ylabel("Response Time (seconds)")
    plt.title("Response Time vs Question Length")
    plt.grid(True, alpha=0.3)

    # 相関係数を計算して表示
    correlation = np.corrcoef(question_lengths, response_times)[0, 1]
    plt.text(
        0.05,
        0.95,
        f"Correlation: {correlation:.3f}",
        transform=plt.gca().transAxes,
        bbox=dict(boxstyle="round", facecolor="white", alpha=0.8),
    )

    plt.tight_layout()
    correlation_path = output_dir / "response_time_vs_question_length.png"
    plt.savefig(correlation_path, dpi=300, bbox_inches="tight")
    plt.close()
    plot_paths.append(str(correlation_path.relative_to(output_dir)))

    return plot_paths


def generate_analysis_report(
    analysis_results: list[dict[str, Any]], plot_paths: list[str]
) -> str:
    """分析結果からレポートを生成する"""
    if not analysis_results:
        return "応答時間が長いメッセージは見つかりませんでした。"

    report_lines = []
    report_lines.append("# 応答時間が長かったメッセージの分析レポート")
    report_lines.append("")
    report_lines.append(f"分析対象メッセージ数: {len(analysis_results)}")
    report_lines.append("")

    # 統計情報
    response_times = [result["user_response_time"] for result in analysis_results]
    avg_time = sum(response_times) / len(response_times)
    max_time = max(response_times)
    min_time = min(response_times)
    median_time = np.median(response_times)
    std_time = np.std(response_times)

    report_lines.append("## 統計情報")
    report_lines.append(f"- 平均応答時間: {avg_time:.2f}秒")
    report_lines.append(f"- 中央値応答時間: {median_time:.2f}秒")
    report_lines.append(f"- 標準偏差: {std_time:.2f}秒")
    report_lines.append(f"- 最大応答時間: {max_time:.2f}秒")
    report_lines.append(f"- 最小応答時間: {min_time:.2f}秒")
    report_lines.append("")

    # セッション別の統計
    session_stats: dict[str, list[float]] = {}
    for result in analysis_results:
        session_name = result["session_name"]
        if session_name not in session_stats:
            session_stats[session_name] = []
        session_stats[session_name].append(result["user_response_time"])

    report_lines.append("## セッション別統計")
    for session_name, times in session_stats.items():
        avg_session_time = sum(times) / len(times)
        report_lines.append(
            f"- {session_name}: {len(times)}件, 平均{avg_session_time:.2f}秒"
        )
    report_lines.append("")

    # プロット画像の追加
    if plot_paths:
        report_lines.append("## 視覚的分析")
        report_lines.append("")

        report_lines.append("### 応答時間の分布")
        report_lines.append("応答時間の全体的な分布とばらつきを示します。")
        report_lines.append("")
        if len(plot_paths) > 0:
            report_lines.append(f"![応答時間の分布]({plot_paths[0]})")
            report_lines.append("")

        report_lines.append("### セッション別応答時間の比較")
        report_lines.append("各参加者の応答時間の傾向を比較します。")
        report_lines.append("")
        if len(plot_paths) > 1:
            report_lines.append(f"![セッション別応答時間]({plot_paths[1]})")
            report_lines.append("")

        report_lines.append("### 時系列での応答時間推移")
        report_lines.append("時間経過に伴う応答時間の変化を示します。")
        report_lines.append("")
        if len(plot_paths) > 2:
            report_lines.append(f"![応答時間の時系列推移]({plot_paths[2]})")
            report_lines.append("")

        report_lines.append("### 質問長と応答時間の関係")
        report_lines.append("質問の長さが応答時間に与える影響を分析します。")
        report_lines.append("")
        if len(plot_paths) > 3:
            report_lines.append(f"![質問長と応答時間の関係]({plot_paths[3]})")
            report_lines.append("")

    # 詳細分析
    report_lines.append("## 詳細分析")
    report_lines.append("")

    # 分析対象の説明を追加
    max_display_count = min(20, len(analysis_results))
    report_lines.append(
        f"以下は応答時間が長かった上位{max_display_count}件の詳細分析です。"
    )
    report_lines.append("各項目は以下の情報を含みます：")
    report_lines.append("- セッション: 対話を行った参加者名")
    report_lines.append("- セッションID: 対話セッションの識別番号")
    report_lines.append("- 文書ID: 参照していた文書の識別番号")
    report_lines.append("- 質問ID: 対話プラン内の質問の識別番号")
    report_lines.append("- 時刻: ユーザーが応答したメッセージの送信時刻")
    report_lines.append("- ステート: 対話システムの内部状態")
    report_lines.append("- Assistantの質問: AIが投げかけた質問内容")
    report_lines.append("- ユーザーの応答: ユーザーが返答した内容")
    report_lines.append("")
    report_lines.append(
        "応答時間は、Assistantが質問を送信してからユーザーが応答するまでの時間を示しています。"
    )
    report_lines.append("")

    for i, result in enumerate(analysis_results[:20], 1):  # 上位20件
        report_lines.append(f"### {i}. 応答時間: {result['user_response_time']:.2f}秒")
        report_lines.append(f"- セッション: {result['session_name']}")
        report_lines.append(f"- セッションID: {result['session_idx']}")
        report_lines.append(f"- 文書ID: {result['doc_idx']}")
        report_lines.append(f"- 質問ID: {result['q_idx']}")
        report_lines.append(f"- 時刻: {result['message_time']}")
        report_lines.append(f"- ステート: {result['state']}")
        report_lines.append("")
        report_lines.append("**Assistantの質問:**")
        report_lines.append(f"```")
        report_lines.append(result["assistant_question"])
        report_lines.append(f"```")
        report_lines.append("")
        if result["assistant_display_text"]:
            report_lines.append("**表示テキスト:**")
            report_lines.append(f"```")
            report_lines.append(result["assistant_display_text"])
            report_lines.append(f"```")
            report_lines.append("")
        report_lines.append("**ユーザーの応答:**")
        report_lines.append(f"```")
        report_lines.append(result["user_message"])
        report_lines.append(f"```")
        report_lines.append("")
        report_lines.append("---")
        report_lines.append("")

    return "\n".join(report_lines)


def save_analysis_to_csv(
    analysis_results: list[dict[str, Any]], output_path: str
) -> None:
    """分析結果をCSVファイルに保存する"""
    import csv

    if not analysis_results:
        return

    fieldnames = [
        "session_name",
        "session_idx",
        "doc_idx",
        "q_idx",
        "user_response_time",
        "message_time",
        "state",
        "assistant_question",
        "assistant_display_text",
        "user_message",
    ]

    with open(output_path, "w", newline="", encoding="utf-8") as csvfile:
        writer = csv.DictWriter(csvfile, fieldnames=fieldnames)
        writer.writeheader()
        for result in analysis_results:
            writer.writerow(result)


def main() -> None:
    """メイン処理"""
    parser = argparse.ArgumentParser(
        description="SessionDataの応答時間を分析し、長時間応答のパターンを特定する"
    )
    parser.add_argument(
        "directory_path", help="SessionDataが保存されているディレクトリのパス"
    )
    parser.add_argument(
        "--threshold",
        type=float,
        default=30.0,
        help="応答時間の閾値（秒）。デフォルト: 30.0",
    )
    parser.add_argument(
        "--output-dir",
        default="analysis_output",
        help="分析結果の出力ディレクトリ。デフォルト: analysis_output",
    )

    args = parser.parse_args()

    directory_path = args.directory_path
    threshold_seconds = args.threshold
    output_dir = Path(args.output_dir)

    if not Path(directory_path).exists():
        print(f"Error: Directory {directory_path} does not exist.")
        sys.exit(1)

    print(f"Loading session data from {directory_path}...")
    try:
        session_data_list = load_session_data_from_directory(directory_path)
    except Exception as e:
        print(f"Error loading session data: {e}")
        sys.exit(1)

    print(f"Loaded {len(session_data_list)} session data entries.")

    if not session_data_list:
        print("No session data found. Exiting.")
        sys.exit(0)

    print(f"Analyzing slow responses (threshold: {threshold_seconds}s)...")
    analysis_results = analyze_slow_responses(session_data_list, threshold_seconds)
    print(f"Found {len(analysis_results)} slow response messages.")

    # 結果を保存
    output_dir.mkdir(exist_ok=True)

    # プロット生成
    print("Generating analysis plots...")
    plot_paths = create_analysis_plots(analysis_results, output_dir)
    print(f"Generated {len(plot_paths)} plots.")

    # レポート生成
    report = generate_analysis_report(analysis_results, plot_paths)

    report_path = output_dir / "slow_response_analysis_report.md"
    with open(report_path, "w", encoding="utf-8") as f:
        f.write(report)
    print(f"Analysis report saved to {report_path}")

    csv_path = output_dir / "slow_response_analysis.csv"
    save_analysis_to_csv(analysis_results, str(csv_path))
    print(f"Analysis data saved to {csv_path}")


if __name__ == "__main__":
    main()
