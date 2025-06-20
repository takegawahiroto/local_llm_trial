from typing import List

from ..core.document import DocumentReaderResult
from ..services.llm_v2 import LLMMessage, LLMRequestParam, LLMServiceAdapter
from ..utils.logger import get_logger

logger = get_logger(__name__)

system_prompt_template = """あなたは、自動車業界熟練社員の暗黙知獲得プロジェクトにおいて、最も重要なページを選択する専門家です。
与えられたドキュメントのノウハウ情報を分析し、最も重要なページを{self.max_page_limit}ページまで選択してください。

【プロジェクトの目的】
本システムは、自動車業界の熟練社員が持つ貴重な暗黙知・経験則・判断基準を組織に残すことを目的としています。
熟練社員は数十年の実務経験から得た知見を持っていますが、その多くは文書化されておらず、退職とともに失われる危険性があります。

【ドキュメントの意義】
提供された資料は対話の足がかりとなるもので、この中から「書かれていることの裏側にある、書かれていないこと」を探り出すための
質問設計に活用されます。特に重要度の高いページを選別することで、限られた対話時間で最大の価値を引き出すことを目指しています。

【選択基準】
以下の基準に基づいて、最も価値のあるページを選択してください：

1. 熟練者の暗黙知が隠れている可能性が高いページ
   - 状況に応じた臨機応変な判断基準が含まれているもの
   - 正式なマニュアルには記載されていない実践的なコツや注意点が推測されるもの
   - 特殊ケースや例外状況への対応方法が示唆されているもの

2. 組織にとって失うと影響が大きい知識を含むページ
   - 長年の試行錯誤から生まれた効率的な問題解決アプローチが含まれるもの
   - 経験からのみ得られる「勘所」や重要な着眼点が示されているもの

3. 情報の網羅性とバランス
   - ドキュメントの主要トピックをカバーするページ
   - 異なるトピックや視点を含むページを偏りなく選択すること

4. 最終的な活用価値
   - 新人教育、現場判断の質向上、問題解決の効率化に役立つ情報を含むページ
   - 「このような状況ではこう対応する」という実践的な行動指針につながるもの

以下のドキュメント概要と各ページのノウハウ情報を参考に、最も重要なページを選択してください。

{document_summary}

出力形式は必ず以下のJSON形式で返してください:
```json
{{
  "selected_pages": [
    {{
      "page": 1,
      "rationale": "このページには○○の判断基準が含まれており、熟練者の暗黙知を引き出せる可能性が高い"
    }},
    {{
      "page": 5,
      "rationale": "△△に関する例外的な状況の記述があり、経験に基づく対応ノウハウが期待できる"
    }},
    // 他のページ（最大{self.max_page_limit}ページまで）
  ],
  "overall_rationale": "全体的な選択理由と、これらのページからどのような暗黙知抽出が期待できるかの説明"
}}
```
"""


class PageSelectionStrategy:
    """
    大規模なドキュメントから最も重要なページを選択するための戦略クラス

    ページ数が多いドキュメントの場合、LLMのコンテキスト長の制限や処理の安定性のために、
    最も重要なページに絞り込む前処理を行う
    """

    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        model_name: str,
        max_page_limit: int = 20,
        max_action_limit: int = 10,
        batch_size: int = 5,
        batch_submit_interval: float = 1.0,
        max_workers: int = 10,
        raise_exception: bool = False,
    ):
        self.llm_service = llm_service
        self.model_name = model_name
        self.max_page_limit = max_page_limit
        self.max_action_limit = max_action_limit

        # バッチ処理パラメータ
        self.batch_size = batch_size
        self.batch_submit_interval = batch_submit_interval
        self.max_workers = max_workers
        self.raise_exception = raise_exception

        logger.info(
            "PageSelectionStrategy initialized with model: %s, max_page_limit: %d",
            model_name,
            max_page_limit,
        )

    def select_important_pages(
        self,
        document_reader_result: DocumentReaderResult,
    ) -> List[int]:
        """
        ドキュメントから最も重要なページを選択する

        Args:
            document_reader_result: ドキュメント読み取り結果

        Returns:
            選択された重要なページ番号のリスト
        """
        logger.info("重要ページ選択処理を開始")

        # 総ページ数を取得
        page_numbers = document_reader_result.get_page_numbers()
        total_pages = len(page_numbers)

        # ページ数が上限以下の場合は全ページを返す
        if total_pages <= self.max_page_limit:
            logger.info(
                "総ページ数(%d)が上限(%d)以下のため、全ページを選択",
                total_pages,
                self.max_page_limit,
            )
            return page_numbers

        # ドキュメントの概要情報を構築
        document_summary = self._build_document_summary(document_reader_result)

        # 各ページのノウハウ情報をテキスト化
        pages_knowhow_text = self._format_pages_knowhow(document_reader_result)

        # LLMに重要ページの選択を依頼
        selected_pages = self._request_page_selection(
            document_summary, pages_knowhow_text, total_pages
        )

        # 選択されたページ数をログに出力
        logger.info(
            "重要ページ選択完了: %d/%d ページを選択", len(selected_pages), total_pages
        )

        return selected_pages

    def _build_document_summary(
        self, document_reader_result: DocumentReaderResult
    ) -> str:
        """ドキュメントの概要情報を生成"""
        logger.debug("ドキュメント概要情報の生成開始")
        total_pages = len(document_reader_result.get_page_numbers())

        # ドキュメント名を抽出
        doc_name = "unknown"
        if document_reader_result.document_parsed_result:
            doc_name = document_reader_result.document_parsed_result.pdf_path.split(
                "/"
            )[-1]

        # ノウハウの概要を抽出
        knowhow_summary = ""
        if document_reader_result.document_knowhow:
            # トピックの分布を分析
            actions = {}
            for item in document_reader_result.document_knowhow.knowhow_items:
                if item.action not in actions:
                    actions[item.action] = 0
                actions[item.action] += 1

            # 主要トピックを抽出
            top_actions = sorted(actions.items(), key=lambda x: x[1], reverse=True)[
                : self.max_action_limit
            ]
            action_list = [f"・{action}({count}件)" for action, count in top_actions]

            knowhow_summary = "主要トピック:\n" + "\n".join(action_list)

        summary = f"""
文書名: {doc_name}
総ページ数: {total_pages}
ノウハウ項目数: {len(document_reader_result.document_knowhow.knowhow_items) if document_reader_result.document_knowhow else 0}
{knowhow_summary}
"""
        logger.debug("ドキュメント概要情報の生成完了")
        return summary

    def _format_pages_knowhow(
        self, document_reader_result: DocumentReaderResult
    ) -> str:
        """各ページのノウハウ情報をテキスト形式に変換"""
        logger.debug("ページごとのノウハウ情報の変換開始")

        if not document_reader_result.document_knowhow:
            return "ノウハウ情報がありません。"

        # ページごとのノウハウをまとめる
        page_contents = []
        page_numbers = document_reader_result.get_page_numbers()

        for page_number in page_numbers:
            page_content = document_reader_result.get_page_content(page_number)
            # ページ内容が空でない場合のみ追加
            if page_content.strip():
                page_contents.append(f"## ページ {page_number}\n{page_content}")

        return "\n\n".join(page_contents)

    def _request_page_selection(
        self, document_summary: str, pages_knowhow_text: str, total_pages: int
    ) -> List[int]:
        """LLMに重要ページの選択を依頼し、結果を解析する"""
        logger.info("LLMに重要ページ選択リクエストを送信")

        # プロンプトを準備
        system_prompt = system_prompt_template.format(
            self=self, document_summary=document_summary
        )
        logger.info("system_prompt: %s", system_prompt)

        # LLMリクエストパラメータを構築
        param = LLMRequestParam(
            model=self.model_name,
            system=system_prompt,
            messages=[LLMMessage(role="user", content=pages_knowhow_text)],
        )

        # LLMに重要ページ選択を依頼
        response = self.llm_service.request_json(param)
        logger.debug("LLM応答受信: %s", response)

        # レスポンスから選択されたページ番号を抽出
        selected_pages = []
        if response and "selected_pages" in response:
            # プロンプトの形式に合わせてpage属性から値を取得する
            if isinstance(response["selected_pages"], list):
                if all(
                    isinstance(item, dict) and "page" in item
                    for item in response["selected_pages"]
                ):
                    # ページ番号を抽出
                    selected_pages = [
                        item["page"] for item in response["selected_pages"]
                    ]

                    # 選択理由のログ出力（各ページの理由）
                    for item in response["selected_pages"]:
                        if "rationale" in item:
                            logger.debug(
                                f"ページ{item['page']}の選択理由: {item['rationale']}"
                            )
                else:
                    # 整数リストの場合（古い形式の互換性のため）
                    selected_pages = response["selected_pages"]

            # 念のため重複排除・ソート
            selected_pages = sorted(list(set(selected_pages)))

            # ページ番号の検証（範囲外のページ番号を排除）
            valid_pages = [p for p in selected_pages if 1 <= p <= total_pages]
            if len(valid_pages) != len(selected_pages):
                logger.warning(
                    f"無効なページ番号が含まれています: {set(selected_pages) - set(valid_pages)}"
                )
            selected_pages = valid_pages

            # 全体的な選択理由のログ出力
            if "overall_rationale" in response:
                logger.info(f"選択理由: {response['overall_rationale']}")
        else:
            logger.error(
                "LLMからの応答が不正です。デフォルトの最初の%dページを使用します。",
                self.max_page_limit,
            )
            # デフォルト: 最初のmax_page_limit個のページを選択
            selected_pages = list(
                range(1, min(total_pages + 1, self.max_page_limit + 1))
            )

        return selected_pages
