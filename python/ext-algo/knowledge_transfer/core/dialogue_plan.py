import json
from enum import Enum
from typing import Any, Literal, Optional

import yaml
from pydantic import BaseModel, ConfigDict, Field

from .document import KnowhowItem
from .document_based_question import DocumentBasedQuestion


class SessionQuestionStatus(str, Enum):
    SKIPPED = "skipped"
    ANSWERED = "answered"
    UNANSWERED = "unanswered"


class SessionDocumentBasedQuestion(DocumentBasedQuestion):
    session_idx: int = Field(
        ..., description="質問が属するセッションID", alias="質問が属するセッションID"
    )
    status: SessionQuestionStatus = Field(
        SessionQuestionStatus.UNANSWERED,
        description="質問の回答状態",
        alias="質問の回答状態",
    )
    metadata: dict[str, Any] = Field(
        default_factory=dict, description="質問のメタデータ"
    )

    @classmethod
    def from_document_based_question(
        cls, document_based_question: DocumentBasedQuestion, session_idx: int
    ) -> "SessionDocumentBasedQuestion":
        return cls(**document_based_question.model_dump(), session_idx=session_idx)


class PersonaQuestion(BaseModel):
    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # ペルソナ質問が属するセッションID
    session_idx: Optional[int] = Field(
        default=0, description="ペルソナ質問が属するセッションID"
    )

    # ドキュメントに紐づかないペルソナ質問項目
    question: str = Field(description="質問文")
    key: str = Field(description="質問文のkey")
    extract_info: str = Field(description="質問文の抽出情報")


class DialoguePlan(BaseModel):
    """質問と知識項目を管理し、様々な方法で出力するためのクラス"""

    model_config = ConfigDict(populate_by_name=True)

    """質問と知識項目を管理し、様々な方法で出力するためのクラス"""
    questions: list[SessionDocumentBasedQuestion] = Field(
        default_factory=list, description="質問のリスト"
    )
    persona_questions: list[PersonaQuestion] = Field(
        default_factory=list, description="ペルソナ質問のリスト"
    )
    knowhow_items: list[KnowhowItem] = Field(
        default_factory=list, description="知識項目のリスト"
    )
    topic: str = Field(alias="対話セッション全体のトピック")
    document_name: str = Field(alias="対話セッション全体の資料名")

    metadata: dict[str, Any] = Field(default_factory=dict, description="メタデータ")

    def set_default_persona_questions(self):
        """デフォルトのペルソナ質問を設定する"""
        self.persona_questions = [
            # 重複あるが、一応部署については聞く
            PersonaQuestion(
                question="具体的な質問に入る前に、[相手の所属部署]で、どのようなお仕事をされてきたのか教えて欲しい",
                key="profile",
                extract_info="対話相手の部署や仕事内容",
                session_idx=0,
            ),
        ]

    def is_valid_session(self, session_idx: int) -> bool:
        """指定されたセッションIDが有効かどうかを確認する"""
        return any(q.session_idx == session_idx for q in self.questions)

    def get_max_session_idx(self) -> int:
        """質問が属するセッションIDの最大値を返す"""
        return max([q.session_idx for q in self.questions])

    def get_sessions(self) -> list[int]:
        """質問が属するセッションidのリストを返す。この時、数値昇順になるようにする必要がある。"""
        return sorted(list(set([q.session_idx for q in self.questions])))

    def get_page_name_from_doc_idx(self, session_idx: int, doc_idx: int) -> str:
        """指定されたインデックスのページ名を返す"""
        return self.get_page_list(session_idx=session_idx)[doc_idx]

    def get_doc_idx_from_page_name(self, session_idx: int, page_name: str) -> int:
        """指定されたページ名の文書のindexを返す"""
        return self.get_page_list(session_idx=session_idx).index(page_name)

    # FIXME: strで返すが、後方互換性のためにkeep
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

    def get_questions_by_page(
        self, session_idx: int, page_name: str
    ) -> list[DocumentBasedQuestion]:
        """指定されたページとセッションの質問リストを返す。sortは不要"""
        return [
            q
            for q in self.questions
            if q.page_name == page_name and q.session_idx == session_idx
        ]

    def get_questions_by_session_idx(
        self, session_idx: int
    ) -> list[DocumentBasedQuestion]:
        """指定されたセッションの質問リストを返す"""
        return [q for q in self.questions if q.session_idx == session_idx]

    def get_question_idx(
        self, session_idx: int, page_name: str, question: DocumentBasedQuestion
    ) -> int:
        """指定されたページとセッションの質問リストの中で、指定された質問のindexを返す"""
        return self.get_questions_by_page(
            session_idx=session_idx, page_name=page_name
        ).index(question)

    # TODO: 将来的にdocument reader result側に移植した方が良さそう。reader resultとplanの手動同期が必要のため
    def get_knowhow(
        self, output_type: Literal["str", "list"] = "list"
    ) -> list[KnowhowItem] | str:
        """知識項目リストを返す。セクションごとではなく、全てまとめていることに注意"""
        knowhow_items = [k for k in self.knowhow_items]
        if output_type == "str":
            return "\n".join([str(k) for k in knowhow_items])
        else:
            return knowhow_items

    # TODO: 将来的にdocument reader result側に移植した方が良さそう。reader resultとplanの手動同期が必要のため
    def get_knowhow_by_page(
        self, page_name: str, output_type: Literal["str", "list"] = "list"
    ) -> list[KnowhowItem] | str:
        """指定されたページの知識項目リストを返す。セクションごとではなく、全てまとめていることに注意"""
        knowhow_items = [
            k for k in self.knowhow_items if k.page == int(page_name.split("p.")[-1])
        ]
        if output_type == "str":
            return "\n".join([str(k) for k in knowhow_items])
        else:
            return knowhow_items

    def get_knowhow_by_page_for_csv_str(self, page_name: str) -> str:
        """指定されたページの知識項目リストを返す。セクションごとではなく、全てまとめていることに注意"""
        knowhow_per_action = {}
        page_number = int(page_name.split("p.")[-1])
        for k in self.knowhow_items:
            if k.page == page_number:
                action = k.action
                if action not in knowhow_per_action:
                    knowhow_per_action[action] = ""
                knowhow_per_action[action] += k.get_as_csv_str() + "\n"
        return "------\n".join(
            [knowhow_per_action[action] for action in knowhow_per_action.keys()]
        )

    def get_page_list_all(self, session_indices: list[int]) -> list[str]:
        """全てのページ名のリストを返す"""
        page_list = []
        for session_idx in session_indices:
            page_list.extend(self.get_page_list(session_idx))
        return sorted(list(set(page_list)), key=lambda x: int(x.split("p.")[-1]))

    def get_questions_by_indices(
        self, indices: list[dict[str, int]]
    ) -> list[DocumentBasedQuestion]:
        """指定されたインデックスの質問リストを返す。indicesは{"session_idx": int, "doc_idx": int, "q_idx": int}の形式であること"""
        all_session_indices = self.get_sessions()

        questions = []
        for session_idx in all_session_indices:
            page_list = self.get_page_list(session_idx)
            for page_name in page_list:
                question_list = self.get_questions_by_page(session_idx, page_name)
                doc_idx = self.get_doc_idx_from_page_name(
                    session_idx=session_idx,
                    page_name=page_name,
                )
                for question in question_list:
                    q_idx = self.get_question_idx(
                        session_idx=session_idx, page_name=page_name, question=question
                    )
                    if {
                        "session_idx": session_idx,
                        "doc_idx": doc_idx,
                        "q_idx": q_idx,
                    } in indices:
                        questions.append(question)
        return questions

    @classmethod
    def from_json_file(cls, path: str) -> "DialoguePlan":
        """JSONファイルからDialoguePlanを読み込む"""
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return cls(**data)

    def to_json_file(self, path: str) -> None:
        """JSONファイルに保存する"""
        with open(path, "w", encoding="utf-8") as f:
            json.dump(self.model_dump(), f, ensure_ascii=False, indent=4)
