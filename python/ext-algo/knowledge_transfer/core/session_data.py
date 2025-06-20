import json
import time
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from knowledge_transfer.version import __version__

from ..utils.logger import get_logger
from .dialogue_plan import DialoguePlan
from .document import DocumentKnowhow, DocumentReaderResult
from .document_based_question import DocumentBasedQuestion

logger = get_logger(__name__)


class Message(BaseModel):
    """対話の1メッセージに付随する情報"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    role: Literal["user", "assistant", "system"] = Field(..., description="ロール")
    content: str = Field(..., description="メッセージの内容")
    display_text: str | None = Field(default=None, description="表示テキスト")
    state: int | None = Field(default=None, description="ステート")
    doc_idx: int | None = Field(default=None, description="文書のindex")
    q_idx: int | None = Field(default=None, description="質問のindex")
    side_story_idx: int | None = Field(default=None, description="脱線した話題のindex")
    session_idx: int = Field(..., description="セッションID")
    total_turn_time: float | None = Field(default=None, description="処理時間")
    time: str = Field(
        default_factory=lambda: datetime.now(timezone(timedelta(hours=9))).strftime(
            "%Y-%m-%d %H:%M:%S%z"
        ),
        description="メッセージが発生した時刻 (JST)",
    )
    version: str = Field(default=__version__, description="アプリケーションバージョン")

    # 追加のメタデータが必要であれば
    metadata: dict[str, Any] = Field(
        default_factory=dict,
        description="メタデータ",
        examples=[
            {"key": "value"},
        ],
    )


class QAKnowhowItem(BaseModel):
    """QA形式のノウハウ1アイテム"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    question: str = Field(default=None, alias="質問")
    answer: str | None = Field(default=None, alias="回答")
    supplementary: str | None = Field(default=None, alias="補足")


class QAKnowhowSupplementary(BaseModel):
    """QA形式のノウハウの補足"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    content: str | None = Field(default=None, alias="補足の内容")


class QAKnowhow(BaseModel):
    """QA形式のノウハウ"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    content: list[QAKnowhowItem] = Field(..., alias="QAペア")
    supplementary: list[QAKnowhowSupplementary] = Field(
        default_factory=list, alias="補足"
    )
    doc_idx: int = Field(..., description="文書のindex")
    session_idx: int = Field(..., description="セッションのindex")

    def to_str(self) -> str:
        """QAベースのノウハウを文字列に変換する"""
        output_str = ""

        # QAペアの処理
        for i, qa_pair in enumerate(self.content):
            output_str += f"- 質問{i+1}: {qa_pair.question}\n"
            output_str += f"\t- 回答: {qa_pair.answer or 'なし'}\n"
            output_str += f"\t- 補足: {qa_pair.supplementary or 'なし'}\n"

        # 補足情報の処理
        output_str += self._supplementary_to_str()

        return output_str

    def _supplementary_to_str(self) -> str:
        """QAベースノウハウの補足のみを文字列に変換する"""
        if self.supplementary:
            output_str = "- その他補足:\n"
            for supplement in self.supplementary:
                output_str += f"\t- {supplement.content}\n"
            return output_str
        return ""


class KnowhowType(BaseModel):
    """ノウハウの大分類と小分類"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    major_category: str = Field(..., alias="大分類")
    minor_category: str = Field(..., alias="小分類")


class TopicQAKnowhowItem(BaseModel):
    """トピックごとのノウハウ1アイテム"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    knowhow: str = Field(..., alias="知識")
    layer: str = Field(..., alias="階層")
    knowhow_type: KnowhowType = Field(..., alias="類型")


class TopicQAKnowhow(BaseModel):
    """トピックごとのノウハウ"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    topic: str = Field(..., alias="トピック")
    content: list[TopicQAKnowhowItem] = Field(..., description="ノウハウリスト")
    doc_idx: int | None = Field(..., description="文書のindex")
    session_idx: int = Field(..., description="セッションのindex")

    def to_str(self) -> str:
        """トピックベースのノウハウを文字列に変換する"""
        output_str = ""
        if self.topic:
            output_str += f"・トピック: {self.topic}\n"
            for content in self.content:
                output_str += " " * 4 + f"・{content.knowhow}\n"
        return output_str


class SideStory(BaseModel):
    """脱線した話題"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    session_idx: int = Field(..., description="セッションのindex")
    q_idx: int = Field(..., description="質問のindex")
    doc_idx: int = Field(..., description="文書のindex")
    side_story_idx: int = Field(default=0, description="脱線した話題のindex")
    topic: str = Field(..., description="脱線した話題")
    knowhow_list: list[TopicQAKnowhow] = Field(..., description="ノウハウリスト")
    remaining_turns: int = Field(..., description="残りの対話回数")

    def to_str(self) -> str:
        """トピックベースのノウハウを文字列に変換する"""
        output_str = ""
        if self.topic:
            output_str += f"・トピック: {self.topic}\n"
            for knowhow in self.knowhow_list:
                output_str += " " * 4 + f"・{knowhow.knowhow}\n"
        return output_str
    

class UpdatedHypothesis(BaseModel):
    """更新された仮説"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    related_knowhow_type: str | None = Field(default=None, description="関連性のタイプ")
    related_knowhow: str | None = Field(default=None, description="関連知識")
    updated_hypothesis: str | None = Field(default=None, description="更新後の仮説")
    session_idx: int = Field(..., description="セッションのindex")
    doc_idx: int = Field(..., description="文書のindex")
    q_idx: int = Field(..., description="質問のindex")
    is_updated: bool = Field(
        default=False,
        description="更新されたかどうか（初期化時はFalse。1回でも更新されたらTrueに）",
    )


class ExpertStoryQuestion(BaseModel):
    """熟練者の経験談を聞くための質問"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    # 文書のどこに対応するか
    doc_idx: int = Field(..., description="文書のindex")
    session_idx: int = Field(..., description="セッションのindex")

    # 以下、生成内容
    content: str = Field(..., description="質問内容")
    target_experience: str | None = Field(
        default=None,
        description="引き出したい経験の種類（例：教育経験、トラブル対応、開発経験）",
    )
    focus_points: str | None = Field(
        default=None, description="特に注目したい具体的なポイントのリスト"
    )
    expected_knowhow_type: str | None = Field(
        default=None,
        description="期待される知見の種類（例：暗黙知、具体的手順、判断基準）",
    )
    context: str | None = Field(default=None, description="質問の文脈や背景情報")

    @property
    def to_str(self) -> str:
        """質問内容を文脈が伝わるように構造化された文字列に変換する"""
        parts = []

        # 基本的な質問内容
        parts.append(f"質問内容：{self.content}")

        # 引き出したい経験の種類があれば追加
        if self.target_experience:
            parts.append(f"引き出したい経験の種類：{self.target_experience}")

        # 注目ポイントがあれば追加
        if self.focus_points:
            parts.append(f"注目ポイント：{self.focus_points}")

        # 期待される知見の種類があれば追加
        if self.expected_knowhow_type:
            parts.append(f"期待される知見の種類：{self.expected_knowhow_type}")

        # 文脈や背景情報があれば追加
        if self.context:
            parts.append(f"質問の背景：{self.context}")

        return "\n".join(parts)


class ExpertStoryPlan(BaseModel):
    """熟練者の経験談を聞くための質問プラン"""

    # 英語のfield名をそのまま使うために、populate_by_nameをTrueにする
    model_config = ConfigDict(populate_by_name=True)

    # field一覧
    dialogue_analysis: dict[str, Any] = Field(
        default_factory=dict,
        description="対話分析結果",
        examples=[
            {
                "key_insights": {
                    "main_theme": "対話から見えてきた中心的なテーマ",
                    "expert_interests": ["熟練者が特に熱心に語った話題"],
                    "potential_experiences": ["引き出せそうな具体的な経験や知見"],
                },
                "context_points": {
                    "from_documents": "資料での説明との関連",
                    "from_practice": "実践的な文脈での展開可能性",
                },
            }
        ],
    )
    guidance_notes: dict[str, Any] = Field(
        default_factory=dict,
        description="対話ガイダンス",
        examples=[
            {
                "sensitive_points": ["配慮すべき話題や領域"],
                "engagement_cues": ["熟練者の興味・関心を示すシグナル"],
            }
        ],
    )
    conversation_plan: dict[str, Any] = Field(
        default_factory=dict,
        description="会話プラン",
        examples=[
            {
                "focus_area": {
                    "topic": "最も掘り下げるべき核心的なトピック",
                    "rationale": "なぜこのトピックに注目するのか",
                },
                "approach": {
                    "entry": "話題に入る自然な切り口",
                    "development": "展開の方向性",
                    "key_questions": ["重要な問いかけの例"],
                },
            }
        ],
    )

    def to_str(
        self,
        include_dialogue_analysis: bool = True,
        include_guidance_notes: bool = True,
        include_conversation_plan: bool = True,
    ) -> str:
        """対話プランを構造化された文字列に変換する"""
        parts = []

        # 対話分析を整形
        if include_dialogue_analysis:
            parts.append("【対話分析】")
            if "key_insights" in self.dialogue_analysis:
                insights = self.dialogue_analysis["key_insights"]
                parts.append(f"■ 主要な洞察")
                parts.append(f"・中心テーマ: {insights.get('main_theme', '')}")
                if "expert_interests" in insights:
                    parts.append("・熟練者の関心事項:")
                    for interest in insights["expert_interests"]:
                        parts.append(f"  - {interest}")
                if "potential_experiences" in insights:
                    parts.append("・引き出せそうな経験/知見:")
                    for exp in insights["potential_experiences"]:
                        parts.append(f"  - {exp}")

            if "context_points" in self.dialogue_analysis:
                context = self.dialogue_analysis["context_points"]
                parts.append("\n■ 文脈の要点")
                parts.append(f"・資料との関連: {context.get('from_documents', '')}")
                parts.append(f"・実践的な展開: {context.get('from_practice', '')}")

        # 対話ガイダンスを整形
        if include_guidance_notes:
            parts.append("\n【対話ガイダンス】")
            if "sensitive_points" in self.guidance_notes:
                parts.append("■ 配慮すべき点:")
                for point in self.guidance_notes["sensitive_points"]:
                    parts.append(f"  - {point}")
            if "engagement_cues" in self.guidance_notes:
                parts.append("■ 興味・関心のシグナル:")
                for cue in self.guidance_notes["engagement_cues"]:
                    parts.append(f"  - {cue}")

        # 会話プランを整形
        if include_conversation_plan:
            parts.append("\n【会話プラン】")
            if "focus_area" in self.conversation_plan:
                focus = self.conversation_plan["focus_area"]
                parts.append("■ 注力領域")
                parts.append(f"・トピック: {focus.get('topic', '')}")
                parts.append(f"・選定理由: {focus.get('rationale', '')}")

            if "approach" in self.conversation_plan:
                approach = self.conversation_plan["approach"]
                parts.append("\n■ アプローチ")
                parts.append(f"・導入方法: {approach.get('entry', '')}")
                parts.append(f"・展開方向: {approach.get('development', '')}")
                if "key_questions" in approach:
                    parts.append("・重要な問いかけ:")
                    for q in approach["key_questions"]:
                        parts.append(f"  - {q}")

        return "\n".join(parts)


class PlanningStatus(str, Enum):
    """対話計画更新のステータス

    一旦シンプルに考える
    - 処理していなくても一応スタートできる
    - 処理落ちしたら最悪そのままでもスタートできる
    - in-progressかそうでないかだけ分かれば良い。in-progressはtimeoutしてたらポーリングした時に強制でnot startedにする
    """

    READY = "ready"
    IN_PROGRESS = "in_progress"


class SessionData(BaseModel):
    """セッションデータ"""

    # ユーザー情報
    name: str | None = Field(default=None, description="ユーザー名")
    department: str | None = Field(default=None, description="ユーザーの部署")

    # 対話計画更新に用いるフィールド
    planning_status: PlanningStatus = Field(default=PlanningStatus.READY)
    planning_status_updated_at: str | None = Field(default=None)

    # 初期的には紐付けがなされていない
    # TODO: temporaryなsession固有のplanをもう一つ用意すると良さそう
    dialogue_plan: DialoguePlan | None = Field(default=None, description="対話プラン")

    # TODO: document reader resultはread-only, frozenにする
    document_reader_result: DocumentReaderResult | None = Field(
        default=None, description="ドキュメントの読み込み結果"
    )

    # 下記は対話中のステータス
    messages: list[Message] = Field(
        default_factory=list, description="対話履歴（蓄積）"
    )
    cur_state: int = Field(
        2, description="現在のステート"
    )  # defaultでゴール合意からスタートする
    cur_doc_idx: int | None = Field(0, description="現在の文書リストのindex")
    cur_q_idx: int | None = Field(0, description="現在の質問リストのindex")
    cur_side_story_idx: int | None = Field(0, description="現在の脱線した話題のindex")
    cur_session_idx: int = Field(0, description="現在のセッションのindex")
    remaining_turns: int | None = Field(default=None, description="残りの対話回数")
    is_completed: bool = Field(
        default=False, description="そのセッションの対話が完了したかどうか"
    )

    # async fields: これらはバックグラウンド処理により書き込みが発生する
    qa_based_knowhow_list: list[QAKnowhow] = Field(
        default_factory=list, description="QAごとに整理されたノウハウ"
    )
    topic_based_knowhow_list: list[TopicQAKnowhow] = Field(
        default_factory=list,
        description="過去のノウハウリスト。トピックごとに整理されたノウハウで、セッション最後の表示とDB格納に使用されている。",
    )
    updated_hypothesis_list: list[UpdatedHypothesis] = Field(
        default_factory=list, description="更新された仮説リスト"
    )
    expert_story_plan: dict[int, ExpertStoryPlan] = Field(
        default_factory=dict,
        description="熟練者の経験談を聞くための質問プラン。keyはsession_idx",
    )

    # 現在は使用していないが後方互換性のために残している
    persona_info: dict[str, dict[str, str | None | int]] = Field(
        default_factory=dict, description="相手のペルソナ情報（蓄積）"
    )
    last_satisfaction_score: int | None = Field(
        default=None, description="直近の対話の満足度スコア"
    )
    last_message_time: float = Field(
        default_factory=lambda: time.time(), description="最後のメッセージの時間（秒）"
    )

    side_story_list: list[SideStory] = Field(
        default_factory=list, description="脱線した話題のリスト"
    )

    @property
    def user_profile(self) -> str:
        return f"名前: {self.name}\n部署: {self.department}"

    @property
    def next_active_session_idx(self) -> int:
        """
        is_completedがTrueなら次のセッション（cur_session_idx + 1）を、
        そうでなければ現在のセッション（cur_session_idx）を返す。

        Returns:
            int: 次にアクティブとなるセッションのインデックス
        """
        return self.cur_session_idx + 1 if self.is_completed else self.cur_session_idx

    def get_and_update_planning_status_with_timeout(
        self, timeout_seconds: int = 600
    ) -> PlanningStatus:
        """
        タイムアウトを考慮した現在のプランニングステータスを返す（JST基準）
        タイムアウトが発生した場合は、ステータスをREADYに更新する
        """
        JST = timezone(timedelta(hours=9))

        # timeout時間以上、in_progressの場合はfallbackされた対話プランを使用することにし、
        # その場合はREADYを返す
        if self.planning_status == PlanningStatus.IN_PROGRESS:
            if self.planning_status_updated_at is not None:
                updated_at_dt = datetime.strptime(
                    self.planning_status_updated_at, "%Y-%m-%d %H:%M:%S%z"
                )
                elapsed = (datetime.now(JST) - updated_at_dt).total_seconds()
                if elapsed > timeout_seconds:
                    # タイムアウト経過したらREADYに変更する
                    self.set_planning_status(PlanningStatus.READY)
        return self.planning_status

    def set_planning_status(self, status: PlanningStatus) -> None:
        """ステータス変更時は必ず時刻も更新（JST基準）"""
        self.planning_status = status

        if status == PlanningStatus.IN_PROGRESS:
            JST = timezone(timedelta(hours=9))
            self.planning_status_updated_at = datetime.now(JST).strftime(
                "%Y-%m-%d %H:%M:%S%z"
            )
        # readyの場合はNoneにする
        elif status == PlanningStatus.READY:
            self.planning_status_updated_at = None

    def is_chat_ready(self) -> bool:
        """
        チャットが準備できているかどうかを返す

        Returns:
            bool: チャットの準備ができていればTrue、そうでなければFalse
        """
        # 対話プランとドキュメントの読み込み結果が両方存在し、プランニングステータスがREADYである場合にチャット準備完了とみなす
        return (
            self.dialogue_plan is not None
            and self.document_reader_result is not None
            and self.get_and_update_planning_status_with_timeout()
            == PlanningStatus.READY
        )

    def append_user_message(self, content: str) -> None:
        current_time = time.time()
        turn_time = current_time - self.last_message_time
        self.last_message_time = current_time
        try:
            self.messages.append(
                Message(
                    role="user",
                    content=content,
                    state=self.cur_state,
                    doc_idx=self.cur_doc_idx,
                    q_idx=self.cur_q_idx,
                    side_story_idx=self.cur_side_story_idx,
                    session_idx=self.cur_session_idx,
                    total_turn_time=turn_time,
                )
            )
        except ValidationError as e:
            error_msg = f"メッセージの型が正しくありません: {str(e)}\n"
            error_msg += (
                f"パラメータ: role=user, content={content}, state={self.cur_state}, "
            )
            error_msg += f"doc_idx={self.cur_doc_idx}, q_idx={self.cur_q_idx}, session_idx={self.cur_session_idx}"
            raise ValueError(error_msg) from e

    def append_assistant_message(
        self,
        content: str,
        display_text: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        current_time = time.time()
        turn_time = current_time - self.last_message_time
        self.last_message_time = current_time
        try:
            self.messages.append(
                Message(
                    role="assistant",
                    content=content,
                    state=self.cur_state,
                    doc_idx=self.cur_doc_idx,
                    q_idx=self.cur_q_idx,
                    side_story_idx=self.cur_side_story_idx,
                    session_idx=self.cur_session_idx,
                    display_text=display_text,
                    metadata=metadata,
                    total_turn_time=turn_time,
                )
            )
        except ValidationError as e:
            error_msg = f"メッセージの型が正しくありません: {str(e)}\n"
            error_msg += f"パラメータ: role=assistant, content={content}, state={self.cur_state}, "
            error_msg += f"doc_idx={self.cur_doc_idx}, q_idx={self.cur_q_idx}, side_story_idx={self.cur_side_story_idx}, session_idx={self.cur_session_idx}"
            raise ValueError(error_msg) from e

    def _align_question_ids(self) -> None:
        """
        DocumentBasedQuestionがDialoguePlanへの割り当て時に新規にidを発行してしまうバグがあったためパッチ対応

        DocumentReaderResultの質問IDとDialoguePlanの質問IDを整合させる
        DocumentReaderResult内のIDを正とし、DialoguePlanの質問IDを
        内容が一致するものについて上書きする。
        一致するものがない場合は新しいIDを割り振る。
        """
        if (
            self.document_reader_result is None
            or self.document_reader_result.document_based_question_list is None
            or self.dialogue_plan is None
        ):
            return

        # DocumentBasedQuestionListの質問を (page_number, content) でマッピング
        doc_questions = (
            self.document_reader_result.document_based_question_list.questions
        )
        doc_q_map = {
            (q.page_number, q.content): q.id for q in doc_questions if q.id is not None
        }

        # DialoguePlanの各質問のidを修正
        for q in self.dialogue_plan.questions:
            key = (q.page_number, q.content)
            if key in doc_q_map:
                new_id = doc_q_map[key]
                if q.id != new_id:
                    logger.info(
                        f"質問IDを修正: {q.page_number} {q.content} {q.id} -> {new_id}"
                    )
                    q.id = new_id
            else:
                logger.warning(
                    f"質問IDが見つからない: {q.page_number} {q.content} {q.id}"
                )

    def init_session(
        self, dialogue_plan: DialoguePlan, document_reader_result: DocumentReaderResult
    ):
        self.dialogue_plan = dialogue_plan
        self.dialogue_plan.set_default_persona_questions()
        self.document_reader_result = document_reader_result

        # ID整合性を確保
        self._align_question_ids()

    @property
    def document_knowhow(self) -> DocumentKnowhow:
        """ドキュメントから抽出されたノウハウを返す"""
        return self.document_reader_result.document_knowhow

    def __str__(self):
        return f"Status(cur_doc_idx={self.cur_doc_idx}, cur_q_idx={self.cur_q_idx}, messages={self.messages}, cur_stage={self.cur_state}, persona_info={self.persona_info})"

    def __repr__(self):
        return self.__str__()

    # 状態更新時のみ使用。対話生成時には全ての履歴が入力されるため未使用。
    def get_current_messages(self):
        messages = [
            message
            for message in self.messages
            if message.state == self.cur_state
            and message.doc_idx == self.cur_doc_idx
            and message.q_idx == self.cur_q_idx
            and message.session_idx == self.cur_session_idx
        ]
        return messages

    # ノウハウ生成時に使用。1ページあたりにquestionは複数あるため、q_idxは考慮しない
    def get_current_messages_with_state_values(
        self, state_values: list[int]
    ) -> list[Message]:
        return [
            message
            for message in self.messages
            if message.state in state_values
            and message.doc_idx == self.cur_doc_idx
            and message.session_idx == self.cur_session_idx
        ]

    def is_knowhow_generated(self) -> bool:
        # self.qa_based_knowhow_listを調べて、status.cur_doc_idxのノウハウが含まれているか確認する必要がある
        return (
            len(
                [
                    x
                    for x in self.qa_based_knowhow_list
                    if x.doc_idx == self.cur_doc_idx
                    and x.session_idx == self.cur_session_idx
                ]
            )
            > 0
        )

    def to_csv(self, file_path: str):
        import csv

        with open(file_path, "w", newline="", encoding="utf-8") as csvfile:
            fieldnames = [
                "role",
                "content",
                "display_text",
                "stage",
                "doc_idx",
                "q_idx",
                "session_idx",
                "total_turn_time",
                "last_satisfaction_score",
            ]
            writer = csv.DictWriter(csvfile, fieldnames=fieldnames)
            writer.writeheader()
            for message in self.messages:
                message_dict = message.model_dump()
                writer.writerow(message_dict)

    # FIXME: このあたりtype hintが間違っているので修正をしたい
    # content=dataはlistである
    def dict_to_qa_based_knowhow(self, data: dict) -> QAKnowhow:
        return QAKnowhow(
            content=data,
            doc_idx=self.cur_doc_idx,
            session_idx=self.cur_session_idx,
        )

    def update_qa_based_knowhow(self, data: dict, doc_idx: int, session_idx: int):
        # 既存のノウハウリストを見て、doc_idxとsession_idxが一致するものを更新する
        #  x.doc_idx == self.cur_doc_idx and x.session_idx == self.cur_session_idxなるidxを取得
        idx = next(
            (
                i
                for i, x in enumerate(self.qa_based_knowhow_list)
                if x.doc_idx == doc_idx and x.session_idx == session_idx
            ),
            None,
        )
        self.qa_based_knowhow_list[idx] = data

    def update_topic_based_knowhow(self, data: dict, doc_idx: int, session_idx: int):
        # 既存のノウハウリストを見て、doc_idxとsession_idxが一致するものを更新する
        #  x.doc_idx == self.cur_doc_idx and x.session_idx == self.cur_session_idxなるidxを取得
        idx = [
            i
            for i, x in enumerate(self.topic_based_knowhow_list)
            if x.doc_idx == doc_idx and x.session_idx == session_idx
        ]
        # idxに当てはまるノウハウを消去
        self.topic_based_knowhow_list = [
            x for i, x in enumerate(self.topic_based_knowhow_list) if i not in idx
        ]
        self.topic_based_knowhow_list.extend(data)

    def add_supplementary(
        self, supplementary: list[dict], doc_idx: int, session_idx: int
    ):
        idx = next(
            (
                i
                for i, x in enumerate(self.qa_based_knowhow_list)
                if x.doc_idx == doc_idx and x.session_idx == session_idx
            ),
            None,
        )
        self.qa_based_knowhow_list[idx].supplementary = [
            QAKnowhowSupplementary(**x) for x in supplementary
        ]

    def dict_to_topic_based_knowhow(self, data: dict) -> list[TopicQAKnowhow]:
        # わからないと答えた場合など、dataが空の場合があるため、その場合は空のTopicQAKnowhowを返す
        if data == []:
            return [
                TopicQAKnowhow(
                    topic="",
                    content=[],
                    doc_idx=self.cur_doc_idx,
                    session_idx=self.cur_session_idx,
                )
            ]
        else:
            topic_based_knowhow_items = []
            for item in data:
                topic_based_knowhow_items.append(
                    TopicQAKnowhow(
                        topic=item.get("トピック", ""),
                        content=item.get("内容", []),
                        doc_idx=self.cur_doc_idx,
                        session_idx=self.cur_session_idx,
                    )
                )
            return topic_based_knowhow_items

    def get_qa_based_knowhow(self, doc_idx: int, session_idx: int) -> QAKnowhow:
        idx = next(
            (
                i
                for i, x in enumerate(self.qa_based_knowhow_list)
                if x.doc_idx == doc_idx and x.session_idx == session_idx
            ),
            None,
        )
        return self.qa_based_knowhow_list[idx]

    def get_topic_based_knowhow(
        self, session_idx: int, doc_idx: int | None = None
    ) -> list[TopicQAKnowhow]:
        if doc_idx is None:
            idx = [
                i
                for i, x in enumerate(self.topic_based_knowhow_list)
                if x.session_idx == session_idx
            ]
        else:
            idx = [
                i
                for i, x in enumerate(self.topic_based_knowhow_list)
                if x.doc_idx == doc_idx and x.session_idx == session_idx
            ]
        return [x for i, x in enumerate(self.topic_based_knowhow_list) if i in idx]
    

    def get_side_story_knowhow(
        self, session_idx: int, side_story_idx: int | None = None, doc_idx: int | None = None
    ) -> list[TopicQAKnowhow]:
        return [
            knowhow for side_story in self.side_story_list 
            if side_story.session_idx == session_idx 
            and (side_story_idx is None or side_story.side_story_idx == side_story_idx)
            and (doc_idx is None or side_story.doc_idx == doc_idx)
            for knowhow in side_story.knowhow_list        
        ]

    # FIXME: 上のメソッドでdoc_idxがNullの場合全ての取得という実装なので
    # 新しくメソッド生やしている
    def get_topic_based_knowhow_null_doc_idx(
        self, session_idx: int
    ) -> list[TopicQAKnowhow]:
        return [
            x
            for x in self.topic_based_knowhow_list
            if x.session_idx == session_idx and x.doc_idx is None
        ]

    def qa_based_knowhow_to_jsonstr(self, doc_idx: int, session_idx: int) -> str:
        qa_based_knowhow = self.get_qa_based_knowhow(doc_idx, session_idx)
        return json.dumps(
            qa_based_knowhow.model_dump(by_alias=True), indent=4, ensure_ascii=False
        )

    def topic_based_knowhow_to_jsonstr(self, doc_idx: int, session_idx: int) -> str:
        # FIXME: ここで無理やりlistをdictに変換し、model_dumpしているが、よりいい方法はありそう
        topic_based_knowhow = self.get_topic_based_knowhow(doc_idx, session_idx)
        dumped = [x.model_dump(by_alias=True) for x in topic_based_knowhow]
        return json.dumps(dumped, indent=4, ensure_ascii=False)
    
    def side_story_knowhow_to_jsonstr(self, session_idx: int, side_story_idx: int) -> str:
        # FIXME: ここで無理やりlistをdictに変換し、model_dumpしているが、よりいい方法はありそう
        side_story_knowhow = self.get_side_story_knowhow(session_idx, side_story_idx)
        dumped = [x.model_dump(by_alias=True) for x in side_story_knowhow]
        return json.dumps(dumped, indent=4, ensure_ascii=False)

    def get_current_session_knowhow_as_str(self) -> str:
        topic_based_knowhow_list = self.get_topic_based_knowhow(
            session_idx=self.cur_session_idx
        )
        topic_based_knowhow = ""
        for k in topic_based_knowhow_list:
            topic_based_knowhow += f"トピック: {k.topic}\n"
            topic_based_knowhow += "内容:\n"
            for item in k.content:
                topic_based_knowhow += f"- {item.knowhow}\n"
            topic_based_knowhow += "\n"
        if not topic_based_knowhow.strip():
            return "（まだノウハウはありません）"
        return topic_based_knowhow
    
    def get_current_session_side_story_knowhow_as_str(self):
        side_story_knowhow_list = self.get_side_story_knowhow(self.cur_session_idx, self.cur_side_story_idx)
        side_story_knowhow = ""
        for k in side_story_knowhow_list:
            side_story_knowhow += f"\n\nトピック: {k.topic}\n\n"
            for item in k.content:
                side_story_knowhow += f"- {item.knowhow}\n"
            side_story_knowhow += "\n"
        return side_story_knowhow

    def remove_qa_based_knowhow_by_session_idx(self, session_idx: int) -> None:
        idx = [
            i
            for i, x in enumerate(self.qa_based_knowhow_list)
            if x.session_idx == session_idx
        ]
        self.qa_based_knowhow_list = [
            x for i, x in enumerate(self.qa_based_knowhow_list) if i not in idx
        ]

    def remove_topic_based_knowhow_by_session_idx(self, session_idx: int) -> None:
        idx = [
            i
            for i, x in enumerate(self.topic_based_knowhow_list)
            if x.session_idx == session_idx
        ]
        self.topic_based_knowhow_list = [
            x for i, x in enumerate(self.topic_based_knowhow_list) if i not in idx
        ]

    def remove_messages_by_session_idx(self, session_idx: int) -> None:
        idx = [i for i, x in enumerate(self.messages) if x.session_idx == session_idx]
        self.messages = [x for i, x in enumerate(self.messages) if i not in idx]

    def remove_persona_info_by_session_idx(self, session_idx: int) -> None:
        for persona in self.persona_info.values():
            if persona.get("session_idx") == session_idx:
                persona["value"] = None

    def remove_side_story_list_by_session_idx(self, session_idx: int) -> None:
        idx = [i for i, x in enumerate(self.side_story_list) if x.session_idx == session_idx]
        self.side_story_list = [x for i, x in enumerate(self.side_story_list) if i not in idx]

    def remove_expert_story_plan_by_session_idx(self, session_idx: int) -> None:
        self.expert_story_plan.pop(session_idx, None)

    def remove_remaining_turns_by_session_idx(self, session_idx: int) -> None:
        self.remaining_turns = None

    def get_updated_hypothesis_list(self, session_idx: int) -> list[UpdatedHypothesis]:
        return [x for x in self.updated_hypothesis_list if x.session_idx == session_idx]

    def get_updated_hypothesis(
        self, session_idx: int, doc_idx: int, q_idx: int
    ) -> UpdatedHypothesis | None:
        return next(
            (
                x
                for x in self.updated_hypothesis_list
                if x.session_idx == session_idx
                and x.q_idx == q_idx
                and x.doc_idx == doc_idx
            ),
            None,
        )

    # 前回の質問が深堀質問でなく、初期質問であるかどうかを判定する
    def was_first_question(self) -> bool:
        assistant_messages = [x for x in self.messages if x.role == "assistant"]
        return (
            assistant_messages[-1].q_idx != assistant_messages[-2].q_idx
            or assistant_messages[-1].doc_idx != assistant_messages[-2].doc_idx
            or assistant_messages[-1].session_idx != assistant_messages[-2].session_idx
        )

    def set_expert_story_plan(
        self, plan: ExpertStoryPlan, session_idx: int | None = None
    ) -> None:
        if session_idx is None:
            self.expert_story_plan[self.cur_session_idx] = plan
        else:
            self.expert_story_plan[session_idx] = plan

    def get_expert_story_plan(self, session_idx: int | None = None) -> ExpertStoryPlan:
        if session_idx is None:
            return self.expert_story_plan.get(self.cur_session_idx, None)
        else:
            return self.expert_story_plan.get(session_idx, None)

    def get_average_turn_time(self) -> float | None:
        """
        1ターン（AI発話＋ユーザー応答）あたりの平均所要時間を計算する
        Returns:
            float | None: 平均所要時間（秒）。有効なデータがない場合はNone
        """
        if len(self.messages) < 2:
            return None

        # assistantとuserそれぞれのturn_timeを集める
        assistant_turn_times = []
        user_turn_times = []

        for msg in self.messages:
            if msg.role == "assistant":
                assistant_turn_times.append(msg.total_turn_time)
            elif msg.role == "user":
                user_turn_times.append(msg.total_turn_time)

        # それぞれの平均を計算して足し合わせる
        avg_assistant_time = sum(assistant_turn_times) / len(assistant_turn_times)
        avg_user_time = sum(user_turn_times) / len(user_turn_times)
        return avg_assistant_time + avg_user_time

    def get_total_turn_time(self) -> float:
        return sum(
            x.total_turn_time for x in self.messages if x.total_turn_time is not None
        )

    def get_page_numbers_to_display(self) -> list[int]:
        """
        現在のセッションで表示するページ番号のリストを取得する

        Returns:
            list[int]: 表示するページ番号のリスト
        """
        if (
            not self.is_chat_ready()
            or self.dialogue_plan is None
            or self.document_reader_result is None
        ):
            return []

        # 文書の全ページ番号を取得
        all_page_numbers = self.document_reader_result.get_page_numbers()

        # 20ページ以下の場合は全てのページを表示
        if len(all_page_numbers) <= 20:
            return all_page_numbers

        # 20ページを超える場合
        # 次のactiveなsession idxを取得
        next_session_idx = self.next_active_session_idx
        session_questions = [
            q for q in self.dialogue_plan.questions if q.session_idx == next_session_idx
        ]
        session_page_numbers = set(q.page_number for q in session_questions)

        # 前後2ページも含める
        expanded_page_numbers = set()
        for page in session_page_numbers:
            expanded_page_numbers.update([page - 2, page - 1, page, page + 1, page + 2])
        valid_page_numbers = [p for p in expanded_page_numbers if p in all_page_numbers]
        return sorted(valid_page_numbers)

    def get_dialogue_plan(self) -> DialoguePlan:
        """
        対話プランを取得する
        """
        if self.dialogue_plan is None:
            raise ValueError("対話プランが存在しません")
        return self.dialogue_plan

    def generate_consolidated_knowhow_report(self) -> list[dict[str, str]]:
        """
        全セッションで収集したノウハウを整理し、ページごとにまとめたレポートを生成する

        Returns:
            list[dict[str, str]]: 各ページのノウハウをまとめた辞書のリスト。各辞書は
                - "ドキュメント名": 対話セッション全体の資料名
                - "ページ番号": 対象ページ
                - "ドキュメントから得たノウハウ": 元資料から得られた知識
                - "教えていただいたノウハウ": 対話から収集したノウハウ
            の形式になっている
        """
        if self.dialogue_plan is None:
            raise ValueError("対話プランが設定されていません")

        # 結果を格納するリスト
        knowhow_report = []

        # ページ一覧を取得
        page_list = self.dialogue_plan.get_page_list_all(
            session_indices=list(range(0, self.cur_session_idx + 1))
        )
        collected_knowhow_by_page = {}

        # セッション昇順にノウハウを収集してページごとに整理
        for session_idx in range(0, self.cur_session_idx + 1):
            for doc_idx, page_name in enumerate(
                self.dialogue_plan.get_page_list(session_idx)
            ):
                assert (
                    page_name in page_list
                ), f"ページ名がページ一覧に存在しません: {page_name}"

                # このセッション・ページのノウハウを取得
                page_knowhow_items = self.get_topic_based_knowhow(
                    session_idx=session_idx, doc_idx=doc_idx
                )

                page_side_story_knowhow_items = self.get_side_story_knowhow(
                    session_idx=session_idx, side_story_idx=None, doc_idx=doc_idx
                )

                # ページごとにノウハウを整理
                if page_name not in collected_knowhow_by_page:
                    collected_knowhow_by_page[page_name] = ""

                # セッション番号を付与
                collected_knowhow_by_page[page_name] += f"[対話#{(session_idx+1)}]\n"

                # 各トピックを文字列に変換して追加
                collected_knowhow_by_page[page_name] += (
                    "\n".join(
                        [knowhow.to_str().strip() for knowhow in page_knowhow_items]
                    )
                    + "\n"
                )

                collected_knowhow_by_page[page_name] += (
                    "\n".join(
                        [knowhow.to_str().strip() for knowhow in page_side_story_knowhow_items]
                    )
                    + "\n"
                )
            # 経験談など共通ノウハウ（doc_idxがNull）を取得
            common_knowhow_items = self.get_topic_based_knowhow_null_doc_idx(
                session_idx=session_idx
            )

            if common_knowhow_items:
                # 共通セクションに格納
                page_name = "共通"
                if page_name not in collected_knowhow_by_page:
                    collected_knowhow_by_page[page_name] = ""

                collected_knowhow_by_page[page_name] += f"[対話#{(session_idx+1)}]\n"
                collected_knowhow_by_page[page_name] += (
                    "\n".join(
                        [knowhow.to_str().strip() for knowhow in common_knowhow_items]
                    )
                    + "\n"
                )

        # ページごとにレポートエントリを作成
        for page_name, knowhow_content in collected_knowhow_by_page.items():
            report_entry = {
                "ドキュメント名": self.dialogue_plan.document_name,
                "ページ番号": page_name,
                "ドキュメントから得たノウハウ": (
                    self.dialogue_plan.get_knowhow_by_page_for_csv_str(
                        page_name
                    ).strip()
                    if page_name != "共通"
                    else "（NA）"
                ),
                "教えていただいたノウハウ": knowhow_content,
            }
            knowhow_report.append(report_entry)

        return knowhow_report

    def get_knowhow_report_as_csv_string(self) -> str:
        """
        全セッションで収集したノウハウを整理し、ページごとにまとめたレポートをCSV形式の文字列に変換する
        """
        knowhow_report = self.generate_consolidated_knowhow_report()

        # CSV形式の文字列を生成
        if len(knowhow_report) > 0:
            # ヘッダー配列
            headers = knowhow_report[0].keys()
            csv_headers = ",".join(headers) + "\n"  # ヘッダー部
            csv_string = ""  # ボディ部
            for row in knowhow_report:
                csv_string += (
                    '"'
                    + '","'.join(str(row[header]) for header in headers)
                    + '"'
                    + "\n"
                )

            return csv_headers + csv_string
        else:
            return ""

    def get_all_questions_by_page(
        self, page_number: int
    ) -> list[DocumentBasedQuestion]:
        """ページ番号に対応するページの質問を取得する"""
        return self.document_reader_result.get_questions_by_page(page_number)

    def sort_planned_questions_for_current_session(self) -> None:
        """
        現在のセッションの質問をページ番号順にソートし、書き換える
        同じページ内の質問については元の順序を維持する

        Returns:
            None
        """
        session_idx = self.cur_session_idx
        indices_to_sort = [
            i
            for i, q in enumerate(self.dialogue_plan.questions)
            if q.session_idx == session_idx
        ]
        original_order = {i: idx for idx, i in enumerate(indices_to_sort)}
        questions_to_sort = [self.dialogue_plan.questions[i] for i in indices_to_sort]
        # ページ番号でソート、同じページの場合は元の順序を維持
        sorted_questions = sorted(
            questions_to_sort,
            key=lambda q: (
                q.page_number,
                original_order[indices_to_sort[questions_to_sort.index(q)]],
            ),
        )
        for idx, sorted_q in zip(indices_to_sort, sorted_questions):
            self.dialogue_plan.questions[idx] = sorted_q

    def get_planned_questions_for_current_session(self) -> list[DocumentBasedQuestion]:
        """現在のセッションの質問を取得する"""
        return self.dialogue_plan.get_questions_by_session_idx(self.cur_session_idx)

    def get_current_session_pages(self) -> list[int]:
        """現在のセッションのページ番号を取得する"""
        current_session_questions = self.get_planned_questions_for_current_session()
        return sorted(
            list(set([question.page_number for question in current_session_questions]))
        )

    def get_unplanned_questions_for_current_session(
        self,
        include_adjacent_pages: bool = True,
        max_questions: int = 15,
    ) -> list[DocumentBasedQuestion]:
        """現在のセッションのページ範囲で、まだ対話プランに含まれていない質問リストを取得する

        Args:
            include_adjacent_pages: 隣接ページの質問も含めるかどうか
            max_questions: 最大質問数（コンテキスト長爆発防止用）

        Returns:
            list[DocumentBasedQuestion]: 対話プランにない質問のリスト（ページ番号順にソート済み）
        """
        # 対話プランとドキュメントの読み込み結果がなければ空リストを返す
        if not self.dialogue_plan or not self.document_reader_result:
            return []

        # まず、対話プランに含まれるページ（予定ページ）を取得
        planned_pages = sorted(self.get_current_session_pages())
        if not planned_pages:
            return []

        total_pages = len(self.document_reader_result.get_page_numbers())

        # 対話プランに含まれる質問のIDを集めておく
        planned_question_ids = set()
        for question in self.get_planned_questions_for_current_session():
            if question.id is not None:
                planned_question_ids.add(question.id)

        unplanned_questions: list[DocumentBasedQuestion] = []
        added_question_ids = set()

        # まずは予定ページから未採用の質問を集める
        for page in planned_pages:
            page_questions = self.get_all_questions_by_page(page)
            for question in page_questions:
                if (
                    question.id is not None
                    and question.id not in planned_question_ids
                    and question.id not in added_question_ids
                ):
                    unplanned_questions.append(question)
                    added_question_ids.add(question.id)
                    if len(unplanned_questions) >= max_questions:
                        # ソートしてから返す
                        return sorted(unplanned_questions, key=lambda q: q.page_number)

        # include_adjacent_pagesがTrueなら、予定ページの左右から段階的に探索する
        if include_adjacent_pages:
            offset = 1
            visited_pages = set(planned_pages)  # すでに調査済みのページ
            while len(unplanned_questions) < max_questions and offset <= total_pages:
                new_pages = set()
                for page in planned_pages:
                    left = page - offset
                    right = page + offset
                    if left >= 1 and left not in visited_pages:
                        new_pages.add(left)
                    if right <= total_pages and right not in visited_pages:
                        new_pages.add(right)
                if not new_pages:
                    break  # 調べるべき新しいページがない場合
                visited_pages.update(new_pages)
                for page in sorted(new_pages):
                    page_questions = self.get_all_questions_by_page(page)
                    for question in page_questions:
                        if (
                            question.id is not None
                            and question.id not in planned_question_ids
                            and question.id not in added_question_ids
                        ):
                            unplanned_questions.append(question)
                            added_question_ids.add(question.id)
                            if len(unplanned_questions) >= max_questions:
                                # ソートしてから返す
                                return sorted(
                                    unplanned_questions, key=lambda q: q.page_number
                                )
                offset += 1

        # 最終的な結果もページ番号でソートして返す
        return sorted(unplanned_questions, key=lambda q: q.page_number)

    def get_unused_questions(
        self, start_page: int | None = None
    ) -> list[DocumentBasedQuestion]:
        """まだ使用されていない質問を取得する。start_pageが指定されている場合は、そのページ以降の質問のみを取得する。"""
        # TODO: max_questionsを指定できるようにする
        all_questions = []
        if self.document_reader_result.document_based_question_list:
            all_questions = (
                self.document_reader_result.document_based_question_list.questions
            )

        # 現在の計画に含まれる質問のページ番号と内容を取得（current session idxより前のものだけ参照する）
        used_questions = {
            (q.page_number, q.content)
            for q in self.dialogue_plan.questions
            if q.session_idx < self.cur_session_idx
        }

        # まだ使用されていない質問を返す（start_pageが指定されている場合は、そのページ以降のみ）
        return [
            q
            for q in all_questions
            if (q.page_number, q.content) not in used_questions
            and (start_page is None or q.page_number >= start_page)
        ]

    def create_session_analysis_context(self) -> str:
        """
        対話履歴（セッション番号含む）を分析するためのコンテキストを作成する。
        セッションデータから分析に必要な情報を抽出し、文字列形式で返す。

        Returns:
            str: 分析用のコンテキスト文字列
        """
        context_parts: list[str] = []

        # セッション基本情報
        context_parts.append("## セッション基本情報\n")
        context_parts.append(f"- 名前: {self.name}")
        context_parts.append(f"- 部署: {self.department}")
        context_parts.append(f"- 現在のセッション番号: {self.cur_session_idx}")

        # ドキュメント情報
        if self.document_reader_result:
            doc_info = self.document_reader_result
            context_parts.append("\n## ドキュメント情報")
            context_parts.append(f"- ドキュメント名: {doc_info.doc_name}")
            total_pages = len(doc_info.get_page_numbers())
            context_parts.append(f"- 総ページ数: {total_pages}")

        # 対話履歴
        context_parts.append("\n## 対話履歴")

        # セッションごとにメッセージをグループ化
        session_messages: dict[int, list["Message"]] = {}
        for msg in self.messages:
            if msg.session_idx is not None:
                session_idx = msg.session_idx
                if session_idx not in session_messages:
                    session_messages[session_idx] = []
                session_messages[session_idx].append(msg)

        # セッション順に対話履歴を追加
        for session_idx in sorted(session_messages.keys()):
            context_parts.append(f"\n### セッション {session_idx}")

            # このセッションの質問を特定
            session_questions = []
            if self.dialogue_plan and self.dialogue_plan.questions is not None:
                session_questions = [
                    q
                    for q in self.dialogue_plan.questions
                    if q.session_idx == session_idx
                ]
                context_parts.append(f"計画された質問数: {len(session_questions)}")

                # 計画された質問のページ範囲
                page_numbers = [
                    q.page_number
                    for q in session_questions
                    if q.page_number is not None
                ]
                if page_numbers:
                    min_page = min(page_numbers)
                    max_page = max(page_numbers)
                    context_parts.append(f"対象ページ範囲: {min_page}～{max_page}")

            # メッセージを追加（run_extract_knowhows_v2.pyを参考にフォーマット）
            for index, msg in enumerate(session_messages[session_idx]):
                role = "熟練者" if msg.role == "user" else "AI"
                context_parts.append(f"[{index}]{role}: {msg.content}")

        return "\n".join(context_parts)

    def get_current_session_knowhow_context_summary(
        self,
        include_doc_summary: bool = True,
        include_pages: bool = True,
        include_page_knowhow: bool = True,
    ) -> str:
        """
        現在のセッションで対象となっているページ範囲のノウハウやサマリーを文字列形式で出力する。

        Args:
            include_pages (bool): ページ範囲情報を含めるか
            include_page_knowhow (bool): 各ページのノウハウを含めるか
            include_doc_summary (bool): ドキュメント全体のノウハウサマリーを含めるか

        Returns:
            str: ページ範囲・ノウハウ・サマリーの情報
        """
        if (
            not self.document_reader_result
            or not self.dialogue_plan
            or not self.dialogue_plan.questions
        ):
            return "ドキュメント情報または計画された質問が存在しません。"

        # 現在のセッションの質問を抽出
        session_questions = [
            q
            for q in self.dialogue_plan.questions
            if q.session_idx == self.cur_session_idx and q.page_number is not None
        ]
        if not session_questions:
            return "このセッションに関連するページ範囲の質問がありません。"

        # ページ範囲を特定
        page_numbers = sorted({q.page_number for q in session_questions})
        min_page = min(page_numbers)
        max_page = max(page_numbers)

        summary_lines: list[str] = []

        if include_doc_summary:
            doc_summary = self.document_reader_result.document_knowhow_summary
            summary_lines.append("■ ドキュメント全体のノウハウサマリー:")
            summary_lines.append(doc_summary.strip())

        if include_pages:
            summary_lines.append(
                f"■ このセッションの対象ページ範囲: {min_page}～{max_page}"
            )
            summary_lines.append("")

        if include_page_knowhow:
            page_knowhow_contents: list[str] = []
            for page_number in page_numbers:
                content = self.document_reader_result.get_page_content(page_number)
                if content.strip():
                    page_knowhow_contents.append(
                        f"---\n【ページ {page_number}】\n{content.strip()}"
                    )
                else:
                    page_knowhow_contents.append(
                        f"---\n【ページ {page_number}】\n（ノウハウなし）"
                    )
            summary_lines.append("■ 各ページの詳細ノウハウ:")
            summary_lines.extend(page_knowhow_contents)
            summary_lines.append("")

        return "\n".join(summary_lines)
