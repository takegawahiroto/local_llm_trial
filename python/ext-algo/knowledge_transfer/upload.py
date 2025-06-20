import json

from pydantic import BaseModel

from .core.dialogue_plan import DialoguePlan
from .core.document import DocumentReaderResult
from .dialogue_planner import LLMInitialPlanner
from .document_reader.main import DocumentReader
from .services.llm_v2 import LLMServiceAdapter


class DocumentUploadResult(BaseModel):
    """ドキュメントリーダーの結果"""

    document_reader_result: DocumentReaderResult
    dialogue_plan: DialoguePlan

    @classmethod
    def from_json_file(cls, path: str) -> "DocumentUploadResult":
        """JSONファイルからDocumentUploadResultを読み込む"""
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return cls(**data)

    def to_json_file(self, path: str) -> None:
        """JSONファイルに保存する"""
        with open(path, "w", encoding="utf-8") as f:
            json.dump(self.model_dump(), f, ensure_ascii=False, indent=4)

    def get_page_content(self, page_number: int) -> str:
        """ページ番号に対応するページの内容を取得する"""
        return self.document_reader_result.get_page_content(page_number)

    def get_page_image_path(self, page_number: int) -> str | None:
        """ページ番号に対応するページの画像パスを取得する"""
        return self.document_reader_result.get_page_image_path(page_number)

    def get_page_numbers(self) -> list[int]:
        """ページ番号のリストを取得する"""
        return self.document_reader_result.get_page_numbers()

    def get_dialogue_plan(self) -> DialoguePlan:
        """対話計画を取得する"""
        return self.dialogue_plan


# DIの構成考え直す
# 外部からDocumentReaderとDialoguePlannerを注入する？
class DocumentUploader:
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        max_page_limit: int = 20,
        max_num_questions_per_session: int = 3,
        time_limit_minutes_per_session: int = 15,
        batch_size: int = 20,
        batch_submit_interval: float = 1.0,
        max_workers: int = 20,
        raise_exception: bool = False,
    ):
        """
        ドキュメントアップローダーのコンストラクタ

        Args:
            llm_service: LLMサービスアダプタ
            model_name: 使用するLLMモデル名
            max_page_limit: 処理する最大ページ数
            max_num_questions_per_session: セッションごとの最大質問数
            time_limit_minutes_per_session: セッションごとの制限時間（分）
            batch_size: バッチ処理のサイズ
            batch_submit_interval: バッチ送信間隔（秒）
            max_workers: 並列処理の最大ワーカー数
            raise_exception: ページごとの例外を発生させるかどうか (基本はFalse)
        """
        # 共通設定
        self.llm_service = llm_service
        self.model_name = model_name

        # ページ数のキャップ設定
        self.max_page_limit = max_page_limit

        # 対話計画の生成設定
        self.max_num_questions_per_session = max_num_questions_per_session
        self.time_limit_minutes_per_session = time_limit_minutes_per_session

        # バッチ処理の設定
        self.batch_size = batch_size
        self.batch_submit_interval = batch_submit_interval
        self.max_workers = max_workers
        self.raise_exception = raise_exception

    def run(self, pdf_path: str, image_save_dir: str) -> DocumentUploadResult:
        """
        ドキュメントを読み込み、対話計画を生成する。
        画像はimage_save_dirに保存される。
        """

        # ドキュメントの読み込み
        document_reader = DocumentReader(
            llm_service=self.llm_service,
            image_save_dir=image_save_dir,
            model_name=self.model_name,
            max_page_limit=self.max_page_limit,
            batch_size=self.batch_size,
            batch_submit_interval=self.batch_submit_interval,
            max_workers=self.max_workers,
            raise_exception=self.raise_exception,
        )
        document_reader_result = document_reader.read(pdf_path)

        # 対話計画の生成
        dialogue_planner = LLMInitialPlanner(
            llm_service=self.llm_service,
            model_name=self.model_name,
            max_num_questions_per_session=self.max_num_questions_per_session,
        )
        dialogue_plan = dialogue_planner.create_plan(document_reader_result)

        # 結果を返す
        return DocumentUploadResult(
            document_reader_result=document_reader_result, dialogue_plan=dialogue_plan
        )
