import re
import unicodedata
from abc import ABC, abstractmethod
from pathlib import Path

from pdf2image import convert_from_path
from pdfminer.high_level import extract_pages
from pdfminer.layout import LTTextContainer

from ..core.document import DocumentParsedResult, ImageParsedResult
from ..utils.logger import get_logger

logger = get_logger(__name__)


class ParserInterface(ABC):
    @abstractmethod
    def parse(self, pdf_path: str) -> DocumentParsedResult:
        pass


def clean_text(text):
    # 1. Unicode 正規化 (NFKC)
    # 互換文字を正準形式に変換し、合成可能な文字を合成する
    cleaned = unicodedata.normalize("NFKC", text)

    # 2. 基本的なクリーニング
    cleaned = cleaned.strip()

    # 3. ページ番号(単独の数字)の削除
    cleaned = re.sub(r"^\d+$", "", cleaned, flags=re.MULTILINE)

    # 4. 不要な記号の削除/置換
    cleaned = re.sub(r"[・]", "、", cleaned)  # 中点を読点に
    cleaned = re.sub(r"[\n\r]+", "\n", cleaned)  # 複数の改行を1つに
    cleaned = re.sub(r"[\t 　]+", " ", cleaned)  # 複数の空白文字を1つに

    # 改行処理
    # 文の途中の改行を削除
    cleaned = re.sub(r"(?<!\n)\n(?!\n)", " ", cleaned)
    # 複数の改行を1つに
    cleaned = re.sub(r"\n+", "\n", cleaned)

    # 5. 箇条書き記号の統一
    cleaned = re.sub(r"^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮]", "・", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"^\(.\)", "・", cleaned, flags=re.MULTILINE)

    # 6. 見出し記号の統一
    cleaned = re.sub(r"^[１２３４５６]．", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"^[\d]+\.\d+", "", cleaned, flags=re.MULTILINE)

    # 7. 特殊文字・記号の統一
    # 全角記号を半角に
    cleaned = re.sub(r"[＝=]", "は", cleaned)
    cleaned = re.sub(r"[（(]", "(", cleaned)
    cleaned = re.sub(r"[）)]", ")", cleaned)
    cleaned = re.sub(r"[｛{]", "{", cleaned)
    cleaned = re.sub(r"[｝}]", "}", cleaned)
    cleaned = re.sub(r"[［[]", "[", cleaned)
    cleaned = re.sub(r"[］]]", "]", cleaned)

    # 8. 空行の削除
    cleaned = "\n".join([line for line in cleaned.split("\n") if line.strip()])

    # 9. 全角数字・アルファベットを半角に変換
    zen_chars = "０１２３４５６７８９ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ"
    han_chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    trans_table = str.maketrans(zen_chars, han_chars)
    cleaned = cleaned.translate(trans_table)

    # 10. 特殊な空白文字の統一
    cleaned = re.sub(
        r"[\u200B\u200C\u200D\u2060\uFEFF]", "", cleaned
    )  # ゼロ幅文字の削除
    cleaned = re.sub(
        r"[\u3000\u2000-\u200F\u2028-\u202F]", " ", cleaned
    )  # 様々な空白を通常の空白に

    return cleaned


def export_images(
    pdf_path: str,
    image_dir: str,
    page_numbers: list[int] | None = None,
    dpi: int = 400,
) -> list[int]:
    image_dir = Path(image_dir)
    image_dir.mkdir(parents=True, exist_ok=True)

    images = convert_from_path(str(pdf_path))
    if page_numbers is None:
        page_numbers = range(1, len(images) + 1)
    for page_num in page_numbers:
        if 1 <= page_num <= len(images):
            image = images[page_num - 1]
            image_path = image_dir / f"{page_num}.jpg"
            image.save(str(image_path), "JPEG", quality=dpi)
    return page_numbers


class PDFMinerTextParser(ParserInterface):
    def __init__(self, image_dir: str, detect_cid: bool = True):
        self.image_dir = image_dir
        self.detect_cid = detect_cid

    def parse(
        self, pdf_path: str, page_numbers: list[int] | None = None
    ) -> DocumentParsedResult:
        parsed_result = DocumentParsedResult(pdf_path=pdf_path)

        # Export images first
        pdf_name = Path(pdf_path).stem
        image_dir = Path(self.image_dir) / pdf_name
        image_dir.mkdir(parents=True, exist_ok=True)

        # まず確実に画像をエクスポート
        exported_pages = export_images(pdf_path, str(image_dir), page_numbers)

        # PDFMinerのテキスト抽出結果を一度すべて取得
        page_texts = {}
        for i, page_layout in enumerate(extract_pages(pdf_path)):
            # ページ番号は1から始まるよう修正 (pageidではなくインデックスを使用)
            page_number = i + 1
            text = ""
            for element in page_layout:
                if isinstance(element, LTTextContainer):
                    text += element.get_text()
            page_texts[page_number] = text  # キーを1ベースのページ番号に

        # 文字化けが検出されたページを記録
        invalid_cid_pages = []

        # エクスポートした画像に対応する順番で処理
        for page_number in exported_pages:
            # ページ番号はすでに1から始まっているので調整不要
            if page_number in page_texts:
                text = page_texts[page_number]
                image_path = image_dir / f"{page_number}.jpg"

                # CID形式の文字化けチェック（detect_cidがTrueの場合のみ）
                if self.detect_cid and is_invalid_cid_text(text):
                    invalid_cid_pages.append(page_number)
                    cleaned_text = ""
                else:
                    cleaned_text = clean_text(text)

                page_result = ImageParsedResult(
                    image_path=str(image_path),
                    page_number=page_number,
                    page_content=cleaned_text,
                )
                parsed_result.pages.append(page_result)
            else:
                # テキストが抽出できなかったページでも画像だけは保存
                image_path = image_dir / f"{page_number}.jpg"
                page_result = ImageParsedResult(
                    image_path=str(image_path),
                    page_number=page_number,
                    page_content="",  # テキストなし
                )
                parsed_result.pages.append(page_result)

        # 最後にまとめて文字化けページを報告（detect_cidがTrueの場合のみ）
        if self.detect_cid and invalid_cid_pages:
            logger.warning(
                f"Invalid CID text found in pages: {', '.join(map(str, invalid_cid_pages))}"
            )

        return parsed_result


def is_invalid_cid_text(text, ratio_threshold=0.05):
    """
    テキストに含まれる(cid:)形式の文字の割合が閾値を超える場合、
    不正なテキスト(文字化け)と判断する

    Args:
        text: 検査対象のテキスト
        ratio_threshold: (cid:)形式の文字の許容割合

    Returns:
        bool: 不正なテキストの場合True、そうでなければFalse
    """
    if text is None or text == "":
        return False

    cid_pattern = r"\(cid:\d+\)"
    cid_matches = re.findall(cid_pattern, text)

    # (cid:)パターンの文字数合計を計算
    cid_chars = sum(len(match) for match in cid_matches)
    text_length = len(text)

    # 文字列全体に対する(cid:)の割合を計算
    return text_length > 0 and (cid_chars / text_length) > ratio_threshold
