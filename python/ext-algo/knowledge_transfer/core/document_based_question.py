import uuid
from typing import Optional

import yaml
from pydantic import BaseModel, ConfigDict, Field


class DocumentBasedQuestion(BaseModel):
    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True, use_enum_values=True)

    # メタデータ
    id: Optional[str] = Field(default_factory=lambda: str(uuid.uuid4())[:8])
    page_number: int = Field(..., description="質問が属するページ番号")

    # 質問属性一覧
    # 順番も重要（to_textメソッドでの出力順番に影響する）
    purpose: str = Field(..., description="質問の目的", alias="質問の目的")
    content: str = Field(..., description="質問内容", alias="質問内容")
    knowledge_content: Optional[str] = Field(
        default=None, description="関連する資料の記載", alias="関連する資料の記載"
    )
    current_understanding: Optional[str] = Field(
        default=None,
        description="資料内容を踏まえた現在の理解",
        alias="資料内容を踏まえた現在の理解",
    )
    unclear_points: Optional[str] = Field(
        default=None, description="資料からは不明瞭な点", alias="資料からは不明瞭な点"
    )
    hypothetical_answer: Optional[str] = Field(
        default=None,
        description="資料内容から推測した仮説的回答",
        alias="資料内容から推測した仮説的回答",
    )
    document_relevance: Optional[str] = Field(
        default=None,
        description="資料の趣旨と質問の関連",
        alias="資料の趣旨と質問の関連",
    )
    category: Optional[str] = Field(
        default=None, description="知識類型", alias="知識類型"
    )

    @property
    def page_name(self) -> str:
        return f"p.{self.page_number}"

    def to_text(
        self,
        by_alias: bool = True,
        exclude: list[str] | None = None,
        exclude_none: bool = True,
    ) -> str:
        """
        質問の内容をテキスト形式に変換し、プロンプト内でコンテキストとして用いる

        Args:
            by_alias (bool, optional): エイリアス名(日本語フィールド名)を使用するかどうか。
                True: 'purpose' -> '質問の目的'のように日本語のエイリアス名を使用
                False: 'purpose'のように英語のフィールド名を使用
                Defaults to True.
            exclude (list[str] | None, optional): 出力から除外するフィールド名のリスト。
                例: ['purpose', 'category']を指定すると、これらのフィールドは出力に含まれない
                フィールド名は by_alias=True なら日本語名、False なら英語名を指定
                Defaults to None.
            exclude_none (bool, optional): None値のフィールドを除外するかどうか。
                True: None値のフィールドを出力から除外
                False: None値のフィールドも"null"として出力に含める
                Defaults to True.

        Returns:
            str: YAML形式の質問内容テキスト

        出力例:
        下記のような質問内容の周辺情報をプロンプトのcontextとして与えたい
            ```
            質問の目的: 締結断面チェックの効率的な実施方法と、各チェック項目の重要度を理解する
            質問内容: 締結断面チェックの各項目（ねじの掛り代、不完全ねじ部の干渉など）の優先順位はありますか？
            関連するノウハウ: 締結断面チェック時の注意点
            知識類型: 思考プロセス
            資料からは不明瞭な点: 実際の設計・製造プロセスにおいて、これらのチェック項目をどのような順序で、どの程度の厳密さで確認しているのか。
            資料内容から推測した仮説的回答: 安全性に直結する項目（例：ねじの掛り代、座面面圧）が最優先され、その後で品質や耐久性に関わる項目がチェックされると推測される。
            資料内容を踏まえた現在の理解: 資料では6つのチェック項目が列挙されているが、優先順位は明示されていない。全ての項目が同等に重要と推測される。
            資料の趣旨と質問の関連: 資料の主要テーマである「締結断面の設計と確認ポイント」に直接関連し、実践的な適用方法を探る
            ```
        """
        data = self.model_dump(
            by_alias=by_alias, exclude=exclude, exclude_none=exclude_none
        )
        return yaml.dump(
            data,
            allow_unicode=True,
            default_flow_style=False,
            sort_keys=False,
        )


class DocumentBasedQuestionList(BaseModel):
    document_summary: str = Field(..., description="ドキュメントの概要")
    questions: list[DocumentBasedQuestion] = Field(
        default_factory=list, description="ドキュメントベースの質問リスト"
    )

    def get_questions_by_page(self, page_number: int) -> list[DocumentBasedQuestion]:
        """指定されたページ番号に属する質問を返す"""
        return [
            question
            for question in self.questions
            if question.page_number == page_number
        ]

    def get_question_by_id(self, question_id: str) -> Optional[DocumentBasedQuestion]:
        """指定されたIDの質問を返す"""
        for question in self.questions:
            if question.id == question_id:
                return question
        return None

    def get_questions_with_index(self) -> list[tuple[int, DocumentBasedQuestion]]:
        """インデックス付きの質問リストを返す（LLMコンテキスト用）"""
        return [(i, question) for i, question in enumerate(self.questions)]
