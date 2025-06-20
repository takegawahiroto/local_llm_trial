from ...core.chat_ui import UIResult
from ...core.session_data import SessionData
from ...services.llm_v2 import LLMModel, LLMServiceAdapter
from ...utils.logger import get_logger
from ..state.state_processor import BaseStateProcessor
from ..state.state_types import DialogueState
from ..state_impl.processor_factory import get_state_processor
from .dialogue_agent_interface import DialogueAgentInterface

logger = get_logger(__name__)


class DialogueAgent(DialogueAgentInterface):
    """
    実際に対話を実行し、UIに必要な結果を返すエージェント
    ステートマシンを用いて対話を実行する
    """

    def __init__(
        self,
        llm_service_adapter: LLMServiceAdapter,
        model_mapping: dict[LLMModel, str],
    ):
        self.llm_service_adapter = llm_service_adapter
        self.model_mapping = model_mapping

        # プロセッサのキャッシュを追加
        self._processor_cache = {}

    def _get_state_processor(self, state: DialogueState) -> BaseStateProcessor:
        # キャッシュにあればそれを返し、なければ新規作成してキャッシュする
        if state not in self._processor_cache:
            self._processor_cache[state] = get_state_processor(
                state=state,
                llm_service_adapter=self.llm_service_adapter,
                model_mapping=self.model_mapping,
            )
        return self._processor_cache[state]

    def run(self, session_data: SessionData) -> UIResult:
        """
        セッションデータをもとに対話を実行し、UIに必要な結果を返す

        Args:
            session_data: セッションデータ

        Returns:
            UIに必要な結果
        """
        current_state = DialogueState(session_data.cur_state)
        logger.info(f"現在のステート: {current_state.name}/{current_state.value}")
        state_processor = self._get_state_processor(current_state)
        metadata = state_processor.process_input(session_data)
        if metadata is None:
            metadata = {}
        next_state = DialogueState(session_data.cur_state)
        if next_state != current_state:
            logger.info(
                f"状態遷移: ステート{current_state.name}/{current_state.value} から ステート{next_state.name}/{next_state.value} へ"
            )
            # ステートを遷移する際は、metadataを引き継がない
            # ステート間で名前衝突が発生するのを防ぐため
            metadata = {}
            state_processor = self._get_state_processor(next_state)
        ui_result = state_processor.generate_response(session_data, metadata)
        return ui_result

    def run_background_tasks(self, session_data: SessionData) -> None:
        """
        対話のバックグラウンドタスクを実行する
        """
        for state in DialogueState:
            processor = self._get_state_processor(state)
            processor.run_background_tasks(session_data)
