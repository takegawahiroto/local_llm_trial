from textwrap import dedent
from typing import Any, Dict, List

from ....core.chat_ui import UIResult
from ....core.dialogue_plan import SessionDocumentBasedQuestion
from ....core.session_data import Message, SessionData
from ....services.llm_v2 import LLMModel, LLMRequestParam
from ....utils.logger import get_logger
from ...state.state_processor import BaseStateProcessor
from ...state.state_types import DialogueState
from ..prompts.goal_agreement import (
    make_fallback_response_prompt,
    make_goal_agreement_checking_prompt,
    make_goal_agreement_prompt,
    make_present_updated_plan_prompt,
    make_update_question_plan_prompt,
)
from ..prompts.shared_setting import make_interviewer_prompt, make_reviewer_prompt

logger = get_logger(__name__)
N_TURNS_EXPERT_STORY = 15


def format_key_points_for_display(
    key_points_data: dict,
    is_expert_story_focus: bool = False,
) -> str:
    """
    key_pointsのデータを表示用に適切にフォーマットする関数

    Args:
        key_points_data: LLMから返されたkey_points（辞書またはリスト）

    Returns:
        str: インデントされた表示用テキスト
    """
    output_lines = []

    # テーマ
    if "theme" in key_points_data:
        output_lines.append(f"- テーマ：{key_points_data['theme']}")

    # 進行
    if "flow" in key_points_data:
        output_lines.append(f"- 進行：{key_points_data['flow']}")

    # 重要ポイント
    if not is_expert_story_focus:
        if (
            "important_points" in key_points_data
            and key_points_data["important_points"]
        ):
            output_lines.append("- 重要ポイント：")
            for point in key_points_data["important_points"]:
                output_lines.append(f"\t- {point}")

    return "\n".join(output_lines)


class GoalAgreementProcessor(BaseStateProcessor):
    """
    目標合意状態の処理

    ① 対話の冒頭で、指定されたページ範囲において、扱うトピックの軌道修正をすることができる
    ② 対話の冒頭で、今日の会話を、ドキュメントの質問解消に使うか、熟練者の話したい過去の経験を自由に話すか2択から選択できる

    ```mermaid
    flowchart LR
        A[プラン提示] --> B{ユーザー承認判定}

        B -->|Yes| C[次ステートへ遷移<br>「QuestionステートまたはExpertStoryステート」]

        B -->|No| D{変更タイプ判定}

        D -->|トピック修正| E[質問修正関数実行]
        E --> F[プラン再提示]
        F --> B

        D -->|進行修正| G[進行修正関数実行<br>ステート遷移を書き換え]
        G --> F

        B -->|その他| H[臨機応変に対応<br>fallback処理]
        H --> B
    ```
    """

    def process_input(self, session_data: SessionData) -> Dict[str, Any]:
        """
        ユーザー入力を処理し、目標合意の状態を判断する

        フローチャートの起点として機能し、ユーザーの承認判定を行う
        """
        logger.info("GoalAgreementProcessor.process_input: 処理開始")
        # 目標合意を尋ねたメッセージへの返答を取得
        filtered_messages = self._get_filtered_messages(session_data)
        logger.info(f"フィルタリングされたメッセージ数: {len(filtered_messages)}")

        # 返答がない場合は空のメタデータを返す（初回表示の場合）
        metadata = {}
        if len(filtered_messages) == 0:
            logger.info("初回表示のため、空のメタデータを返します")
            return metadata

        # ユーザー承認判定のフローを実行
        logger.info("ユーザー承認判定フローを実行します")
        return self._handle_user_approval(session_data, filtered_messages)

    def generate_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """目標合意の応答を生成する"""
        logger.info("GoalAgreementProcessor.generate_response: 処理開始")
        filtered_messages = self._get_filtered_messages(session_data)
        is_twice = len(filtered_messages) > 0
        request_type = metadata.get("request_type", "その他")
        logger.info(f"応答生成: is_twice={is_twice}, request_type={request_type}")
        question_context = "\n".join(
            [
                f"ページ番号: {q.page_number}, 質問: {q.content}"
                for q in session_data.get_planned_questions_for_current_session()
            ]
        )

        if is_twice:
            # プラン再提示：ユーザーのフィードバックに基づいて修正したプランを提示
            if request_type in ["トピック変更", "自由対話希望"]:
                logger.info(f"プラン再提示フローを実行: request_type={request_type}")
                is_expert_story_focus = request_type == "自由対話希望"
                logger.info(f"is_expert_story_focus={is_expert_story_focus}")

                # トピック変更の場合は質問プランを更新
                if request_type == "トピック変更":
                    logger.info("トピック変更が指定されました。質問を変更します。")
                    update_question_plan_data = self._update_question_plan(
                        session_data, filtered_messages
                    )
                    user_request_response = update_question_plan_data.get(
                        "user_request_response", {}
                    )
                    thinking_process = (
                        "対応できたこと: "
                        + user_request_response.get("addressed_requests", "N/A")
                        + "\n"
                        + "対応できなかったこと: "
                        + user_request_response.get("unaddressed_requests", "N/A")
                    )

                    question_context_updated = "\n".join(
                        [
                            f"ページ番号: {q.page_number}, 質問: {q.content}"
                            for q in session_data.get_planned_questions_for_current_session()
                        ]
                    )
                    question_context_before = question_context
                    question_context = dedent(
                        """
                    #### 変更前
                    {question_context_before}

                    #### 変更後
                    {question_context_updated}

                    #### 対応内容の詳細
                    {thinking_process}
                    """
                    ).format(
                        question_context_before=question_context_before,
                        question_context_updated=question_context_updated,
                        thinking_process=thinking_process,
                    )
                    logger.info(f"プラン再提示のコンテキスト: {question_context}")

                return self._present_updated_plan(
                    session_data=session_data,
                    is_expert_story_focus=is_expert_story_focus,
                    question_context=question_context,
                )
            else:
                # その他の場合はフォールバック応答を生成
                logger.info(f"フォールバック応答を生成: request_type={request_type}")
                return self._generate_fallback_response(session_data, metadata)
        else:
            # プラン提示：初回の目標合意プランを提示
            logger.info("初回の目標合意プランを提示します")
            return self._present_initial_plan(session_data)

    def _handle_user_approval(
        self, session_data: SessionData, filtered_messages: List[Message]
    ) -> Dict[str, Any]:
        """
        ユーザー承認判定と後続処理を行う

        フローチャートのノードB（ユーザー承認判定）を起点とする処理フロー
        """
        logger.info("_handle_user_approval: ユーザー承認判定処理を開始")
        # 目標合意の確認を行う
        system_reviewer_prompt = make_reviewer_prompt(name=session_data.name)
        goal_agreement_checking_prompt = make_goal_agreement_checking_prompt(
            messages=filtered_messages,
            n_histories=2,
        )
        param = LLMRequestParam(
            system=system_reviewer_prompt,
            messages=goal_agreement_checking_prompt,
            model=self.get_model_name(LLMModel.GPT_4_1),
        )
        logger.info("LLMリクエスト送信: 目標合意確認")
        data = self.llm_service_adapter.request_json(param)
        logger.info(f"目標合意確認レスポンス: {data}")

        # 合意状態の確認
        is_goal_agreed = data.get("is_goal_agreed", False)
        agreed_dialogue_flow = data.get("agreed_dialogue_flow", None)
        request_type = data.get("request_type", "その他")
        requested_topic = data.get("requested_topic", None)
        reasoning = data.get("reasoning", "")
        logger.info(
            f"合意状態: is_goal_agreed={is_goal_agreed}, request_type={request_type}"
        )

        # メタデータを準備
        metadata = {
            "is_goal_agreed": is_goal_agreed,
            "agreed_dialogue_flow": agreed_dialogue_flow,
            "request_type": request_type,
            "requested_topic": requested_topic,
            "reasoning": reasoning,
        }

        # 承認された場合は次のステートに遷移
        is_expert_story_focus = agreed_dialogue_flow == "経験談のみ"
        if is_goal_agreed:
            logger.info(
                f"目標合意が得られたため次のステートに遷移します: is_expert_story_focus={is_expert_story_focus}"
            )
            self._transition_state(
                session_data,
                is_expert_story_focus=is_expert_story_focus,
            )
        else:
            logger.info(
                f"目標合意が得られなかったため、request_type={request_type}に基づいて処理を継続します"
            )
        return metadata

    def _present_initial_plan(self, session_data: SessionData) -> UIResult:
        """
        初回の目標合意プランを提示する

        フローチャートのノードA（プラン提示）に対応
        """
        logger.info("_present_initial_plan: 初回プラン提示処理を開始")
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        questions = session_data.get_planned_questions_for_current_session()
        logger.info(f"計画された質問数: {len(questions)}")
        filtered_messages = self._get_filtered_messages(session_data)
        question_context = "\n".join(
            [f"ページ番号: {q.page_number}, 質問: {q.content}" for q in questions]
        )
        logger.info(f"質問コンテキスト: {question_context}")

        goal_agreement_prompts = make_goal_agreement_prompt(
            messages=filtered_messages,
            question_context=question_context,
            n_histories=10,
        )
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=goal_agreement_prompts,
            model=self.get_model_name(LLMModel.GPT_4_1),
        )
        logger.info("LLMリクエスト送信: 初回プラン提示")
        data = self.llm_service_adapter.request_json(param)
        logger.info(f"LLMレスポンス: {data}")
        content = data.get("content", "")
        key_points = data.get("key_points", {})
        # フォーマット関数を使用して表示用テキストを生成
        display_text = format_key_points_for_display(
            key_points, is_expert_story_focus=False
        )
        logger.info("初回プラン提示処理完了")
        return UIResult(response=content, display_text=display_text)

    def _present_updated_plan(
        self,
        session_data: SessionData,
        is_expert_story_focus: bool,
        question_context: str,
    ) -> UIResult:
        """
        修正後のプランを再提示する

        フローチャートのノードF（プラン再提示）に対応
        """
        logger.info(
            f"_present_updated_plan: プラン再提示処理を開始 (is_expert_story_focus={is_expert_story_focus})"
        )
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )

        # フィルタリングされたメッセージを取得
        filtered_messages = self._get_filtered_messages(session_data)
        logger.info(
            f"プラン再提示用のフィルタリングされたメッセージ数: {len(filtered_messages)}"
        )

        # プラン再提示のプロンプトを生成
        present_updated_plan_prompt = make_present_updated_plan_prompt(
            is_expert_story_focus=is_expert_story_focus,
            question_context=question_context,
            messages=filtered_messages,
            n_histories=3,
        )

        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=present_updated_plan_prompt,
            model=self.get_model_name(LLMModel.GPT_4_1),
        )
        data = self.llm_service_adapter.request_json(param)
        content = data.get("content", "")
        key_points = data.get("key_points", {})
        # フォーマット関数を使用して表示用テキストを生成
        display_text = format_key_points_for_display(
            key_points, is_expert_story_focus=is_expert_story_focus
        )
        logger.info("プラン再提示処理完了")
        return UIResult(response=content, display_text=display_text)

    def _generate_fallback_response(
        self, session_data: SessionData, metadata: Dict[str, Any]
    ) -> UIResult:
        """
        フォールバック処理を行う
        """
        logger.info("_generate_fallback_response: フォールバック処理を開始")
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )
        filtered_messages = self._get_filtered_messages(session_data)
        logger.info(
            f"フォールバック用のフィルタリングされたメッセージ数: {len(filtered_messages)}"
        )
        current_session_questions = (
            session_data.get_planned_questions_for_current_session()
        )
        initial_questions_context = "\n".join(
            [
                f"ページ番号: {q.page_number}, 質問の目的: {q.purpose}, 質問: {q.content}"
                for q in current_session_questions
            ]
        )
        other_questions = session_data.get_unplanned_questions_for_current_session()
        other_questions_context = "\n".join(
            [
                f"ページ番号: {q.page_number}, 質問の目的: {q.purpose}, 質問: {q.content}"
                for q in other_questions
            ]
        )
        fallback_response_prompt = make_fallback_response_prompt(
            initial_questions=initial_questions_context,
            other_questions=other_questions_context,
            messages=filtered_messages,
            n_histories=10,
        )
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=fallback_response_prompt,
            model=self.get_model_name(LLMModel.GPT_4_1),
        )
        logger.info("LLMリクエスト送信: フォールバック応答")
        data = self.llm_service_adapter.request_json(param)
        logger.info(f"LLMレスポンス: {data}")
        content = data.get("content", "")
        logger.info("フォールバック処理完了")
        return UIResult(response=content)

    #
    # ユーティリティメソッド（既存メソッドの維持と修正）
    #

    def _get_filtered_messages(self, session_data: SessionData) -> List[Message]:
        """現在のセッションと状態に関連するメッセージをフィルタリングする"""
        return [
            message
            for message in session_data.messages
            if (
                message.session_idx == session_data.cur_session_idx
                and message.state == session_data.cur_state
                and message.content != ""
            )
        ]

    def _update_question_plan(
        self,
        session_data: SessionData,
        filtered_messages: List[Message],
        save_question_changes: bool = True,
    ) -> dict:
        """ユーザーのフィードバックに応じた質問リストの修正プロンプトを生成する"""
        system_interviewer_prompt = make_interviewer_prompt(
            profile=session_data.user_profile
        )

        # 現在のセッションの質問リストを取得
        current_session_questions = (
            session_data.get_planned_questions_for_current_session()
        )
        original_questions = [
            {
                "id": q.id,
                "page_number": q.page_number,
                "purpose": q.purpose,
                "content": q.content,
            }
            for q in current_session_questions
        ]

        initial_questions_context = "\n".join(
            [
                f"ID: {q.id}, ページ番号: {q.page_number}, 質問の目的: {q.purpose}, 質問: {q.content}"
                for q in current_session_questions
            ]
        )
        other_questions = session_data.get_unplanned_questions_for_current_session()
        other_questions_context = "\n".join(
            [
                f"ID: {q.id}, ページ番号: {q.page_number}, 質問の目的: {q.purpose}, 質問: {q.content}"
                for q in other_questions
            ]
        )
        update_question_plan_prompt = make_update_question_plan_prompt(
            initial_questions=initial_questions_context,
            other_questions=other_questions_context,
            messages=filtered_messages,
            n_histories=3,
        )
        param = LLMRequestParam(
            system=system_interviewer_prompt,
            messages=update_question_plan_prompt,
            model=self.get_model_name(LLMModel.GPT_4_1),
        )
        data = self.llm_service_adapter.request_json(param)
        logger.info(f"質問リスト更新のLLMレスポンス: {data}")

        # 質問リストの変更履歴を記録
        question_changes = []
        # ユーザーリクエストを保存
        user_request = ""
        for message in filtered_messages[-3:]:
            if message.role == "user":
                user_request = message.content
                break

        # 予定の修正
        question_updates = data.get("question_updates", [])
        if question_updates:
            for question_update in question_updates:
                old_question_id = question_update.get("old_question_id", None)
                new_question_id = question_update.get("new_question_id", None)
                reason = question_update.get("reason", "")

                if old_question_id is None or new_question_id is None:
                    continue

                logger.info(
                    f"質問更新: {old_question_id} -> {new_question_id}, 理由: {reason}"
                )

                # 古い質問を見つける
                old_question = None
                old_question_index = -1
                for i, q in enumerate(session_data.dialogue_plan.questions):
                    if q.id == old_question_id:
                        old_question = q
                        old_question_index = i
                        break

                if old_question and old_question_index != -1:
                    # 新しい質問を見つける
                    new_question = None
                    for q in session_data.get_unplanned_questions_for_current_session():
                        if q.id == new_question_id:
                            new_question = q
                            break

                    if new_question:
                        # 変更内容を記録
                        change_record = {
                            "old_question_id": old_question_id,
                            "old_question_content": old_question.content,
                            "new_question_id": new_question_id,
                            "new_question_content": new_question.content,
                            "reason": reason,
                            "user_request": user_request,
                        }
                        question_changes.append(change_record)

                        # 元の位置に新しい質問を挿入（順序を維持）
                        session_idx = old_question.session_idx
                        # 質問を更新する前にログに記録
                        logger.info(
                            f"質問を更新します: {old_question_id}「{old_question.content}」-> {new_question_id}「{new_question.content}」"
                        )
                        session_data.dialogue_plan.questions[old_question_index] = (
                            SessionDocumentBasedQuestion.from_document_based_question(
                                new_question, session_idx
                            )
                        )
                    else:
                        logger.warning(
                            f"新しい質問ID {new_question_id} が見つかりませんでした"
                        )
                else:
                    logger.warning(
                        f"古い質問ID {old_question_id} が見つかりませんでした"
                    )

            # 質問差し替え後、ページ順にソート
            session_data.sort_planned_questions_for_current_session()

        # 変更後の現在のセッションの質問リストを取得
        updated_session_questions = (
            session_data.get_planned_questions_for_current_session()
        )

        if save_question_changes:
            updated_questions = [
                {
                    "id": q.id,
                    "page_number": q.page_number,
                    "purpose": q.purpose,
                    "content": q.content,
                }
                for q in updated_session_questions
            ]

            # 変更履歴をCSVとJSONに出力
            self._save_question_changes(
                original_questions,
                updated_questions,
                question_changes,
                user_request,
            )

        return data

    def _save_question_changes(
        self, original_questions, updated_questions, question_changes, user_request=""
    ):
        """質問リストの変更履歴を保存する"""
        import csv
        import json
        import os
        from datetime import datetime

        # 保存ディレクトリを作成
        debug_dir = os.path.join("debug", "question_changes")
        os.makedirs(debug_dir, exist_ok=True)

        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        base_filename = f"{timestamp}"

        # JSONで詳細な変更履歴を保存
        json_path = os.path.join(debug_dir, f"{base_filename}.json")
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "timestamp": timestamp,
                    "user_request": user_request,
                    "original_questions": original_questions,
                    "updated_questions": updated_questions,
                    "changes": question_changes,
                },
                f,
                ensure_ascii=False,
                indent=2,
            )

        # CSVで比較しやすい形式で保存
        csv_path = os.path.join(debug_dir, f"{base_filename}.csv")
        with open(csv_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(
                [
                    "質問番号",
                    "旧質問ID",
                    "旧質問内容",
                    "新質問ID",
                    "新質問内容",
                    "変更理由",
                    "ユーザーリクエスト",
                ]
            )

            # 変更があった質問のマッピングを作成
            change_map = {
                change["old_question_id"]: change for change in question_changes
            }

            # すべての質問を処理
            for i, old_q in enumerate(original_questions):
                old_id = old_q["id"]
                new_q = (
                    updated_questions[i]
                    if i < len(updated_questions)
                    else {"id": "", "content": "削除されました"}
                )

                if old_id in change_map:
                    change = change_map[old_id]
                    writer.writerow(
                        [
                            i + 1,
                            old_id,
                            old_q["content"],
                            change["new_question_id"],
                            change["new_question_content"],
                            change["reason"],
                            user_request,
                        ]
                    )
                else:
                    # 変更がなかった質問
                    writer.writerow(
                        [
                            i + 1,
                            old_id,
                            old_q["content"],
                            new_q["id"],
                            new_q["content"],
                            "変更なし",
                            (
                                user_request if i == 0 else ""
                            ),  # 最初の行だけユーザーリクエストを表示
                        ]
                    )

        logger.info(f"質問変更履歴を保存しました: {json_path}, {csv_path}")

    def _transition_state(
        self,
        session_data: SessionData,
        is_expert_story_focus: bool,
    ):
        """目標合意が得られた場合の処理を行う"""
        logger.info("目標合意が得られました。状態を遷移します。")

        # ユーザーの選択に応じて適切な状態に遷移
        if is_expert_story_focus:
            logger.info("エキスパートストーリーに進みます。")
            session_data.cur_state = DialogueState.EXPERT_STORY.value
            # 特定のページに紐づかないのでリセット
            session_data.cur_doc_idx = None
            session_data.cur_q_idx = None
            # ここで残りターン数を初期化する
            session_data.remaining_turns = N_TURNS_EXPERT_STORY
        else:
            logger.info("ドキュメント質問に進みます。")
            session_data.cur_state = DialogueState.QUESTION.value
