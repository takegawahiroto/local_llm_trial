import json
import textwrap
import uuid
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field

from .document_based_question import DocumentBasedQuestion, DocumentBasedQuestionList


class ImageParsedResult(BaseModel):
    """
    ドキュメントのページを解析した結果。
    """

    image_path: str
    page_number: int
    page_content: str


class DocumentParsedResult(BaseModel):
    """
    ドキュメントを解析した結果。
    """

    pdf_path: str
    pages: list[ImageParsedResult] = Field(default_factory=list)

    @property
    def _page_numbers_are_unique(self) -> bool:
        """
        ページ番号が一意であることを確認する。
        """
        return len(self.page_numbers) == len(set(self.page_numbers))

    def model_post_init(self, __context: Any) -> None:
        if not self._page_numbers_are_unique:
            raise ValueError("ページ番号は一意である必要があります。")

    @property
    def page_numbers(self) -> list[int]:
        """
        ページ番号のリストを取得する。
        """
        return sorted([page.page_number for page in self.pages])

    def get_page_image_path(self, page_number: int) -> str | None:
        """
        ページ番号に対応するページの画像パスを取得する。
        """
        return next(
            (page.image_path for page in self.pages if page.page_number == page_number),
            None,
        )


class KnowhowPlainItem(BaseModel):
    """ノウハウの1アイテム（平文）"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    content: str | None = Field(default=None, alias="ノウハウ平文")
    page: int = Field(default=None, alias="ページ")


class KnowhowItem(BaseModel):
    """ノウハウの1アイテム"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    class Condition(BaseModel):
        # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
        model_config = ConfigDict(populate_by_name=True)
        summary: Optional[str] = Field(default=None, alias="概要")
        details: Optional[str] = Field(default=None, alias="詳細")

    class Rationale(BaseModel):
        # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
        model_config = ConfigDict(populate_by_name=True)
        summary: Optional[str] = Field(default=None, alias="概要")
        details: Optional[str] = Field(default=None, alias="詳細")

    id: Optional[str] = Field(default_factory=lambda: str(uuid.uuid4())[:8])
    action: str | None = Field(default=None, alias="アクション")
    conditions: Condition = Field(default_factory=Condition, alias="条件")
    rationale: Rationale = Field(default_factory=Rationale, alias="根拠")
    tips: str | None = Field(default=None, alias="コツ")
    page: int = Field(default=None, alias="ページ")

    def get_as_markdown_str(self) -> str:
        """
        ノウハウの内容を<details>形式の文字列として取得する。

        Returns:
            str: フォーマットされた<details>形式の文字列。
        """

        def format_section(content: Optional[str], indent: int = 1) -> str:
            """
            Helper function to format content with indentation.
            """
            if not content:
                return ""
            return "".join(
                "\t" * indent + f"- {line.strip().lstrip('-・')}" + "\n"
                for line in content.splitlines() if line.strip()
            )

        details = "<details>\n"
        details += f"<summary>{self.action or '不明'}</summary>\n\n"

        # Add conditions
        if self.conditions.details:
            details += "- 条件:\n"
            details += format_section(self.conditions.details)

        # Add rationale
        if self.rationale.details:
            details += "- 根拠:\n"
            details += format_section(self.rationale.details)

        # Add tips
        if self.tips:
            details += "- コツ:\n"
            details += format_section(self.tips)

        details += "</details>"
        return details

    def get_as_csv_str(self, exclude_attr: List[str] = None) -> str:
        """
        ノウハウの内容を文字列として取得する。日本語エイリアスを動的に取得。

        Args:
            exclude_attr (List[str], optional): 除外する属性名リスト（モデルのフィールド名）。
                                               デフォルトは['id', 'page']。
        Returns:
            str: フォーマットされたノウハウ文字列。
        """
        # デフォルト除外
        if exclude_attr is None:
            exclude_attr = ["id", "page"]

        # モデルのフィールド名 -> エイリアスマッピング
        alias_map: Dict[str, str] = {
            field_name: field.alias for field_name, field in self.model_fields.items()
        }

        # エイリアスでの除外セット
        exclude_aliases = {
            alias_map[name] for name in exclude_attr if name in alias_map
        }

        # エイリアスキーでのモデルダンプ
        data: Dict[str, Any] = self.model_dump(by_alias=True, exclude=exclude_attr)

        lines: List[str] = []
        # ダンプのキー順に沿って出力
        for alias, value in data.items():
            if alias in exclude_aliases or value in (None, {}, ""):
                continue

            # ネストされたModelの場合
            if isinstance(value, dict):
                # 元のフィールド名取得
                field_name = next(key for key, a in alias_map.items() if a == alias)
                nested_model: Type[BaseModel] = self.model_fields[field_name].annotation
                # ネストモデルのフィールドを動的に処理
                for nested_name, nested_field in nested_model.model_fields.items():
                    nested_alias = nested_field.alias
                    nested_val = value.get(nested_alias)
                    if nested_val:
                        lines.append(f"- {alias}/{nested_alias}:")
                        for line in textwrap.dedent(nested_val).strip().splitlines():
                            line = line.strip()  # 先頭と末尾の空白を削除
                            if line.startswith(("-", "・")):
                                line = line[
                                    1:
                                ]  # 先頭の1文字（ハイフンまたは中黒）を削除
                            lines.append(f"    - {line}")
            else:
                # 単純フィールド
                lines.append(f"- {alias}:")
                for line in textwrap.dedent(value).strip().splitlines():
                    line = line.strip()  # 先頭と末尾の空白を削除
                    if line.startswith(("-", "・")):
                        line = line[1:]  # 先頭の1文字（ハイフンまたは中黒）を削除
                    lines.append(f"    - {line}")

        return "\n".join(lines)


class ModifiedKnowhowItem(KnowhowItem):
    """修正されたノウハウの1アイテム"""

    modified_reason: str | None = Field(default=None, alias="修正理由")
    content_before: str | None = Field(default=None, alias="修正前")


class DocumentKnowhowPlain(BaseModel):
    """ドキュメントから抽出されたノウハウ（平文）の一覧"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    knowhow_items: list[KnowhowPlainItem] = Field(
        default_factory=list, alias="ノウハウリスト"
    )

    def get_page_numbers(self) -> list[int]:
        return list(set([item.page for item in self.knowhow_items]))

    def get_page_knowhows(
        self, page_number: int
    ) -> list[KnowhowItem] | list[ModifiedKnowhowItem]:
        return [item for item in self.knowhow_items if item.page == page_number]

    def get_page_content(self, page_number: int) -> str:
        """
        指定されたページ番号に対応するページの内容を取得する。

        Args:
            page_number (int): ページ番号

        Returns:
            str: ページの内容
        """
        # 1つのページに複数ノウハウがあっても1つのテキストになっているので、1つ目を取得
        return self.get_page_knowhows(page_number)[0].content


class DocumentKnowhow(BaseModel):
    """ドキュメントから抽出されたノウハウの一覧"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    knowhow_items: list[KnowhowItem] | list[ModifiedKnowhowItem] = Field(
        default_factory=list, alias="ノウハウリスト"
    )

    def get_page_numbers(self) -> list[int]:
        return list(set([item.page for item in self.knowhow_items]))

    def get_page_knowhows(
        self, page_number: int
    ) -> list[KnowhowItem] | list[ModifiedKnowhowItem]:
        return [item for item in self.knowhow_items if item.page == page_number]

    def get_page_knowhows_by_action(
        self, page_number: int
    ) -> dict[str, list[KnowhowItem] | list[ModifiedKnowhowItem]]:
        knowhows_by_action = {}
        for item in self.get_page_knowhows(page_number):
            if item.action not in knowhows_by_action:
                knowhows_by_action[item.action] = []
            knowhows_by_action[item.action].append(item)
        return knowhows_by_action

    def get_page_content(self, page_number: int) -> str:
        """
        指定されたページ番号に対応するページの内容を取得する。

        Args:
            page_number (int): ページ番号

        Returns:
            str: ページの内容
        """
        actions = self.get_page_knowhows_by_action(page_number)

        lines = []
        for action, knowhow_items in actions.items():
            for knowhow_item in knowhow_items:
                lines.append(f"{knowhow_item.get_as_markdown_str()}")
            lines.append("")  # トピック間の空行

        return "\n".join(lines)


class DocumentReaderResult(BaseModel):
    """
    ドキュメントを読み込んだ結果の全てを保管するjsonファイルの内容
    ドキュメントのパース結果（ノウハウとは独立な文書そのものの内容）と、抽出ノウハウの一覧を保持する
    """

    document_parsed_result: DocumentParsedResult | None = Field(default=None)
    document_knowhow: DocumentKnowhow | None = Field(default=None)
    document_knowhow_plain: DocumentKnowhowPlain | None = Field(default=None)
    document_based_question_list: DocumentBasedQuestionList | None = Field(default=None)
    metadata: dict = Field(default_factory=dict)

    @classmethod
    def from_json_file(cls, path: str) -> "DocumentReaderResult":
        """JSONファイルからDocumentReaderResultを読み込む"""
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return cls(**data)

    def to_json_file(self, path: str) -> None:
        """JSONファイルに保存する"""
        with open(path, "w", encoding="utf-8") as f:
            json.dump(self.model_dump(), f, ensure_ascii=False, indent=4)

    def get_page_content(self, page_number: int) -> str:
        """ページ番号に対応するページの内容を取得する"""
        return self.document_knowhow.get_page_content(page_number)

    def get_page_image_path(self, page_number: int) -> str | None:
        """ページ番号に対応するページの画像パスを取得する"""
        return self.document_parsed_result.get_page_image_path(page_number)

    def get_page_numbers(self) -> list[int]:
        """ページ番号のリストを取得する"""
        return sorted(self.document_parsed_result.page_numbers)

    def get_questions_by_page(self, page_number: int) -> list[DocumentBasedQuestion]:
        """ページ番号に対応するページの質問を取得する"""
        return self.document_based_question_list.get_questions_by_page(page_number)

    @property
    def doc_name(self) -> str:
        """
        ドキュメントファイル名を返す
        """
        if self.document_parsed_result and getattr(
            self.document_parsed_result, "pdf_path", None
        ):
            return self.document_parsed_result.pdf_path.split("/")[-1]
        return "unknown"

    @property
    def document_knowhow_summary(self) -> str:
        """
        ドキュメントのノウハウ概要情報を生成

        Returns:
            ドキュメントの概要情報（str）
        """
        total_pages = len(self.get_page_numbers())

        # ノウハウの概要を抽出
        knowhow_summary = ""
        if self.document_knowhow:
            # アクションの分布を分析
            actions = {}
            action_content_samples = {}  # アクションごとの内容サンプルを保存

            for item in self.document_knowhow.knowhow_items:
                if item.action not in actions:
                    actions[item.action] = 0
                    action_content_samples[item.action] = []
                actions[item.action] += 1

                # 各アクションの代表的な内容を最大3つまで保存
                if len(action_content_samples[item.action]) < 3:
                    # 内容が長すぎる場合は切り詰める
                    content = item.get_as_csv_str()
                    if len(content) > 100:
                        content = content[:97] + "..."
                    action_content_samples[item.action].append(content)

            # 主要アクションを抽出（上位5つに制限）
            top_actions = sorted(actions.items(), key=lambda x: x[1], reverse=True)[:10]

            # アクションとその内容サンプルを含む概要を作成
            action_summaries = []
            for action, count in top_actions:
                action_summary = f"【{action}】({count}件)\n"
                for i, content in enumerate(action_content_samples[action]):
                    action_summary += f"  - {content}\n"
                action_summaries.append(action_summary)

            knowhow_summary = "主要アクションと内容サンプル:\n" + "\n".join(
                action_summaries
            )
        summary = f"""
文書名: {self.doc_name}
総ページ数: {total_pages}
ノウハウ項目数: {len(self.document_knowhow.knowhow_items) if self.document_knowhow else 0}
{knowhow_summary}
"""
        return summary
