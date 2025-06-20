from typing import Any, Dict

from ....core.chat_ui import UIResult
from ....core.session_data import SessionData
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor

logger = get_logger(__name__)


DEFAULT_RESPONSE = """
この文書についての対話は以上になります！
貴重なお時間を割いてくださり、ありがとうございました！
また新たな文書が追加された際には、ぜひお力添えをいただけますと幸いです。
引き続きよろしくお願いいたします。
"""


class SessionEndProcessor(BaseStateProcessor):
    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        logger.info("Processing session end input")
        # セッション終了処理は常に1回で完了
        return {}

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        logger.info("Generating session end response")

        # セッションの完了状態を設定
        # TODO: ライフサイクル管理を見直す
        # この瞬間に session idxをインクリメントした方が良い
        # session dataの方にcomplete session methodを追加する
        session_data.is_completed = True

        return UIResult(response=DEFAULT_RESPONSE, is_finished=True)
