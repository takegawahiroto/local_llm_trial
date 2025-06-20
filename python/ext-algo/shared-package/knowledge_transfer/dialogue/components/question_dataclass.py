import json
from typing import Literal, Optional

import yaml
from pydantic import BaseModel, ConfigDict, Field


class DocumentBasedQuestion(BaseModel):
    """
    ドキュメントに紐づく質問の型
    """

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    purpose: str = Field(..., description="質問の目的")
    content: str = Field(..., description="質問内容")
    page_name: str = Field(..., description="質問が属するページ名")
    session_idx: Optional[int] = Field(
        default=None, description="質問が属するセッションID"
    )

    # 以下は任意にしておく（特に、広めのトピック質問では不要）
    knowledge_content: Optional[str] = Field(
        default=None, description="関連するノウハウ"
    )
    category: Optional[Literal["思考プロセス", "スキル", "知識"]] = Field(
        default=None, description="知識類型"
    )
    unclear_points: Optional[str] = Field(default=None, desc="資料からは不明瞭な点")
    hypothetical_answer: Optional[str] = Field(
        default=None, description="資料内容から推測した仮説的回答"
    )
    current_understanding: Optional[str] = Field(
        default=None, description="資料内容を踏まえた現在の理解"
    )
    document_relevance: Optional[str] = Field(
        default=None, description="資料の趣旨と質問の関連"
    )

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


# ページごとのノウハウ
class KnowledgeGroup(BaseModel):
    """
    特定のページから得られたノウハウの型
    トピックごとに箇条書きでまとめられている
    """

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)
    topic: str = Field(alias="トピック")
    knowledge_items: list[str] = Field(default_factory=list, alias="内容")

    def to_text(self, by_alias: bool = True, exclude: list[str] | None = None) -> str:
        """
        ノウハウの内容をテキスト形式に変換し、プロンプト内でコンテキストとして用いる
        """
        data = self.model_dump(by_alias=by_alias, exclude=exclude)
        return yaml.dump(
            data, allow_unicode=True, default_flow_style=False, sort_keys=False
        )


class KnowledgeItem(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    """ドキュメント内の特定のページに紐づく知識項目"""
    content: str = Field(..., alias="知識の内容")
    topic: str = Field(..., alias="知識が属するトピック")
    page_name: str = Field(..., alias="知識が属するページ名")

    def to_text(self, by_alias: bool = True, exclude: list[str] | None = None) -> str:
        """
        ノウハウの内容をテキスト形式に変換し、プロンプト内でコンテキストとして用いる
        """
        data = self.model_dump(by_alias=by_alias, exclude=exclude)
        return yaml.dump(
            data, allow_unicode=True, default_flow_style=False, sort_keys=False
        )


class PersonaQuestion(BaseModel):
    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    """ドキュメントに紐づかないペルソナ質問項目"""
    question: str = Field(description="質問文")
    key: str = Field(description="質問文のkey")
    extract_info: str = Field(description="質問文の抽出情報")
    session_idx: Optional[int] = Field(
        default=0, description="ペルソナ質問が属するセッションID"
    )


class QuestionInfo(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    """質問と知識項目を管理し、様々な方法で出力するためのクラス"""
    questions: list[DocumentBasedQuestion] = Field(
        default_factory=list, description="質問のリスト"
    )
    persona_questions: list[PersonaQuestion] = Field(
        default_factory=list, description="ペルソナ質問のリスト"
    )
    knowledge_items: list[KnowledgeItem] = Field(
        default_factory=list, description="知識項目のリスト"
    )
    topic: str = Field(alias="対話セッション全体のトピック")
    document_name: str = Field(alias="対話セッション全体の資料名")

    def get_max_session_idx(self) -> int:
        """質問が属するセッションIDの最大値を返す"""
        return max([q.session_idx for q in self.questions])

    def get_sessions(self) -> list[int]:
        """質問が属するセッションidのリストを返す。この時、数値昇順になるようにする必要がある。"""
        return sorted(list(set([q.session_idx for q in self.questions])))

    def get_page_name_from_doc_idx(self, session_idx: int, doc_idx: int) -> str:
        """指定されたインデックスのページ名を返す"""
        return self.get_page_list(session_idx=session_idx)[doc_idx]

    def get_page_list(self, session_idx: int) -> list[str]:
        """あるセッションで実施する質問のページ名のリストを返す。数値昇順になるようにする必要がある。"""
        return sorted(
            list(
                set(
                    [
                        q.page_name
                        for q in self.questions
                        if q.session_idx == session_idx
                    ]
                )
            ),
            key=lambda x: int(x.split("p.")[-1]),
        )

    def get_questions_by_session(self, session_idx: int) -> list[DocumentBasedQuestion]:
        """指定されたセッションの質問リストを返す。sortは不要"""
        return [q for q in self.questions if q.session_idx == session_idx]

    def get_questions_by_page(
        self, session_idx: int, page_name: str
    ) -> list[DocumentBasedQuestion]:
        """指定されたページとセッションの質問リストを返す。sortは不要"""
        return [
            q
            for q in self.questions
            if q.page_name == page_name and q.session_idx == session_idx
        ]

    def get_knowledge_by_page(
        self, page_name: str, output_type: Literal["str", "list"] = "list"
    ) -> list[KnowledgeItem] | str:
        """指定されたページの知識項目リストを返す。セクションごとではなく、全てまとめていることに注意"""
        knowledge_items = [k for k in self.knowledge_items if k.page_name == page_name]
        if output_type == "str":
            return "\n".join(
                [k.to_text(exclude=["page_name"]) for k in knowledge_items]
            )
        else:
            return knowledge_items

    @classmethod
    def from_json(cls, file_path: str) -> "QuestionInfo":
        with open(file_path, "r", encoding="utf-8") as file:
            data = json.load(file)
        return cls(**data)

    def to_json(self, file_path: str, by_alias: bool = True, exclude_none: bool = True):
        with open(file_path, "w", encoding="utf-8") as file:
            json.dump(
                self.model_dump(by_alias=by_alias, exclude_none=exclude_none),
                file,
                ensure_ascii=False,
                indent=4,
            )
