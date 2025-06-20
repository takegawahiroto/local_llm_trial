"""
セッションデータから意味のあるデータを抽出するクラス群

TODO: coreのディレクトリ構造は整理する
models/と共通ユーティリティに分かれるため
"""

from abc import ABC, abstractmethod

from ...services.llm_v2 import LLMMessage, LLMRequestParam, LLMServiceAdapter
from ...utils.logger import get_logger
from ..session_data import SessionData
from .session_data_analyzer_prompts import SESSION_ANALYZER_PROMPT, USER_PROMPT_TEMPLATE

logger = get_logger(__name__)


class SessionDataAnalyzerInterface(ABC):
    @abstractmethod
    def analyze(self, session_data: SessionData) -> str:
        """
        セッションデータを分析して、文字列を返す
        """
        pass


class SessionDataAnalyzerImpl(SessionDataAnalyzerInterface):
    def __init__(self, llm_service: LLMServiceAdapter, model: str):
        self.llm_service: LLMServiceAdapter = llm_service
        self.model: str = model

    def analyze(self, session_data: SessionData) -> str:
        """
        セッションデータを分析して、次回の対話計画に役立つ分析結果を文字列で返す

        Args:
            session_data: 分析対象のセッションデータ

        Returns:
            str: LLMによる分析結果
        """
        context = session_data.create_session_analysis_context()
        logger.info(f"セッションデータの分析を開始します: {context}")
        user_prompt = USER_PROMPT_TEMPLATE.format(context=context)
        param = LLMRequestParam(
            model=self.model,
            system=SESSION_ANALYZER_PROMPT,
            messages=[LLMMessage(role="user", content=user_prompt)],
        )
        analysis_result = self.llm_service.request(param)
        logger.info(f"セッションデータの分析が完了しました: {analysis_result}")
        return analysis_result
