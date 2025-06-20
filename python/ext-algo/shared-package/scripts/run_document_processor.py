"""
使用例:
デフォルト設定の場合：
> poetry run python scripts/run_document_processor.py

- ドキュメントのパス、ページ番号、出力先パスを指定可能で、質問生成までを一気通貫で実行可能です
- 以下のコマンドライン引数を指定可能です：
    - `model_name`: 使用するLLMの種類（`gpt-4o` または `claude_35_sonnet`）
    - インプットデータの入力：
        - `document_path`: PDF形式のドキュメントへのパス（デフォルト: `data/pdf/giya.pdf`）
        - `page_numbers`: 処理するページ番号のリスト（指定しない場合は全ページを処理）
        - `parsed_text_path`: （任意）PDFから抽出されたテキストのパス
    - 出力データの保存先：
        - `image_dir`: PDFから変換された各ページ画像の保存ディレクトリのパス（デフォルト: `data/images`）
        - `save_dir`: 最終コンテキストの保存ディレクトリのパス（デフォルト: `data/context`）

コマンドライン引数を指定して実行する場合の例：
> poetry run python scripts/run_document_processor.py --model_name gpt-4o --document_path data/pdf/neji.pdf --page_numbers 1 2 3

パイプラインは以下のステップを実行します:
1. PDFページを画像に変換 (image_dirに保存)
2. 画像からテキストを抽出
3. 抽出したテキストを処理・構造化
4. 最終コンテキストをYAMLまたはJSON形式で保存 (save_pathの拡張子で形式を決定)

注意: GPTとClaudeモデルの環境変数設定が必要です
- AZURE_OPENAI_MODEL_GPT4O: GPT-4モデル
- AWS_CLAUDE_MODEL_SONNET: Claudeモデル

"""

import argparse
import os
from pathlib import Path

from dotenv import load_dotenv

from knowledge_transfer import DocumentProcessor

load_dotenv()
GPT_MODEL = os.getenv("AZURE_OPENAI_MODEL_GPT4O")
CLAUDE_MODEL = os.getenv("AWS_CLAUDE_MODEL_SONNET")

# 引数の設定
parser = argparse.ArgumentParser(description="ドキュメント処理パイプライン")
parser.add_argument(
    "--model_name",
    type=str,
    choices=["gpt-4o", "claude_35_sonnet"],
    default="claude_35_sonnet",
    help="使用するLLMの種類（gpt-4oまたはclaude_35_sonnet）",
)
parser.add_argument(
    "--document_path",
    type=str,
    default=str(Path("data") / "pdf" / "giya.pdf"),
    help="入力PDFドキュメントのパス",
)
parser.add_argument(
    "--page_numbers",
    type=int,
    nargs="+",
    default=[2, 3, 4, 5, 6, 7, 8, 9, 10],
    help="処理するページ番号のリスト",
)
parser.add_argument(
    "--parsed_text_path",
    type=str,
    default=None,
    help="パースしたテキストの保存パス",
)

# 下記は基本カスタマイズ不要です
parser.add_argument(
    "--image_dir",
    type=str,
    default=str(Path("data") / "images"),
    help="抽出した画像の保存ディレクトリ",
)
parser.add_argument(
    "--save_dir",
    type=str,
    default=str(Path("data") / "context"),
    help="最終コンテキストの保存パス",
)

args = parser.parse_args()


if __name__ == "__main__":
    pdf_path = Path(args.document_path)
    pdf_name = pdf_path.stem
    context_save_path = str(Path(args.save_dir) / f"{pdf_name}.yaml")
    image_save_dir = str(Path(args.image_dir) / pdf_name)
    print("次のパラメータでパイプラインを実行します。")
    print(f"PDFファイル名: {pdf_name}")
    print(f"コンテキスト保存先: {context_save_path}")
    print(f"画像保存先: {image_save_dir}")

    if args.model_name == "gpt-4o":
        document_processor = DocumentProcessor(
            document_path=args.document_path,
            page_numbers=args.page_numbers,
            image_dir=image_save_dir,
            parsed_text_path=args.parsed_text_path,
            llm_provider="gpt",
            llm_model=GPT_MODEL,
        )
        document_processor.run_all(save_path=context_save_path)
    elif args.model_name == "claude_35_sonnet":
        document_processor = DocumentProcessor(
            document_path=args.document_path,
            page_numbers=args.page_numbers,
            image_dir=image_save_dir,
            parsed_text_path=args.parsed_text_path,
            llm_provider="claude",
            llm_model=CLAUDE_MODEL,
        )
        document_processor.run_all(save_path=context_save_path)
    else:
        raise ValueError(f"Invalid LLM provider: {args.llm_provider}")
