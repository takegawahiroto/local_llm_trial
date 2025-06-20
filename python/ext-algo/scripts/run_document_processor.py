from pathlib import Path

from pdf2image import convert_from_path
from tqdm import tqdm

from knowledge_transfer.document_processor.document_processor import DocumentProcessor


def save_pdf_as_images(pdf_path: str, output_dir: str, quality: int = 400) -> int:
    pdf_path = Path(pdf_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    images = convert_from_path(str(pdf_path))
    for i, image in tqdm(
        enumerate(images), total=len(images), desc="PDFを画像に変換中"
    ):
        image_path = output_dir / f"{i+1}.jpg"
        image.save(str(image_path), "JPEG", quality=quality)
    return len(images)


def main(
    document_path: str,
    image_dir: str,
    page_numbers: list[int] | None,
    context_save_path: str,
    use_cache: bool = True,
    image_quality: int = 400,
):
    # First convert PDF to images
    n_pages = save_pdf_as_images(document_path, image_dir, image_quality)
    if page_numbers is None:
        page_numbers = list(range(1, n_pages + 1))
        print(
            f"ページ番号が指定されていないため、全てのページを処理します。ページ数: {n_pages}"
        )

    # Then process the document
    dp = DocumentProcessor(
        document_path=document_path,
        image_dir=image_dir,
        page_numbers=page_numbers,
        use_cache=use_cache,
    )
    dp.run_all(save_path=context_save_path)


if __name__ == "__main__":
    import argparse
    import time
    from datetime import datetime

    parser = argparse.ArgumentParser(description="ドキュメント処理を実行します")
    parser.add_argument("document_path", type=str, help="PDFファイルのパス")
    parser.add_argument("image_dir", type=str, help="画像を保存するディレクトリのパス")
    parser.add_argument(
        "--page-numbers",
        type=int,
        nargs="+",
        help="処理対象のページ番号（スペース区切りで複数指定可）",
    )
    parser.add_argument(
        "--context-save-dir",
        type=str,
        default="data/contexts",
        help="コンテキストを保存するディレクトリのパス",
    )
    parser.add_argument(
        "--no-cache", action="store_true", help="キャッシュを使用しない"
    )
    parser.add_argument(
        "--image-quality",
        type=int,
        default=400,
        help="保存する画像の品質(デフォルト: 400)",
    )

    args = parser.parse_args()

    current_time = datetime.now().strftime("%Y%m%d_%H%M")
    pdf_name = args.document_path.split("/")[-1].replace(".pdf", "")
    context_save_path = f"{args.context_save_dir}/{pdf_name}_{current_time}.yaml"
    Path(args.context_save_dir).mkdir(parents=True, exist_ok=True)

    start_time = time.time()
    main(
        document_path=args.document_path,
        image_dir=args.image_dir,
        page_numbers=args.page_numbers,
        context_save_path=context_save_path,
        use_cache=not args.no_cache,
        image_quality=args.image_quality,
    )
    end_time = time.time()
    elapsed_time = end_time - start_time
    print(f"処理時間: {elapsed_time:.2f}秒")

"""
example:
python scripts/run_document_processor.py "data/documents/01.pdf" "data/documents/images" --page-numbers 1 2 --context-save-dir "data/contexts"
"""
