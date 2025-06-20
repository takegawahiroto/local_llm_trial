import os
from typing import Literal

from knowledge_transfer.dialogue.components import (
    BaseComponent,
    DialogueHistory,
    ExpertStory,
    ExpertStoryStart,
    KnowhowGen,
    PersonaHearing,
    Question,
    QuestionInfo,
    QuestionStart,
    WrapUp,
)
from knowledge_transfer.dialogue.shared_setting import (
    make_interviewer_prompt,
    make_reviewer_prompt,
)
from knowledge_transfer.utils.llm_factory import get_service
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)


def run_dialogue(
    question_info_path: str,
    dialogue_history_path: str | None = None,
    model_name: Literal["gpt-4o", "claude_35_sonnet"] | None = None,
    knowhow_format: Literal["topic_based", "qa_based"] | None = None,
    session_idx: int | None = None,
    override_history: bool = False,
):
    """対話システムを実行する関数

    Args:
        question_info_path (str): 質問リストのJSONファイルパス
        dialogue_history_path (str | None, optional): 対話履歴のJSONファイルパス. デフォルトはNone
        model_name (Literal["gpt-4o", "claude_35_sonnet"] | None, optional): 使用するLLMの種類. デフォルトはNone
        knowhow_format (Literal["topic_based", "qa_based"] | None, optional): ノウハウの生成形式. デフォルトはNone
        session_idx (int | None, optional): 質問リストの中で取り扱うセッションのインデックス. デフォルトはNone

    Raises:
        ValueError: サポートされていないmodel_nameが指定された場合

    Note:
        必要な環境変数:
        - AZURE_OPENAI_MODEL_GPT4O: GPT-4モデルを使用する場合
        - AWS_CLAUDE_MODEL_SONNET: Claude-3 Sonnetモデルを使用する場合
    """

    llm_service = get_service(model_name)

    question_info = QuestionInfo.from_json(file_path=question_info_path)

    if model_name == "gpt-4o":
        model_id = os.getenv("AZURE_OPENAI_MODEL_GPT4O")
    elif model_name == "claude_35_sonnet":
        model_id = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    else:
        raise ValueError(f"model_name: {model_name} is not supported")

    stages: list[BaseComponent] = [
        PersonaHearing(
            persona_q_list=question_info.persona_questions, model_name=model_id
        ),
        QuestionStart(model_name=model_id, topic=question_info.topic),
        Question(
            model_name=model_id,
            question_info=question_info,
            session_idx=session_idx,
        ),
        KnowhowGen(model_name=model_id, knowhow_format=knowhow_format),
        ExpertStoryStart(model_name=model_id, topic=question_info.topic),
        ExpertStory(
            model_name=model_id,
            session_idx=session_idx,
            knowhow_format=knowhow_format,
        ),
        WrapUp(
            model_name=model_id,
            question_info=question_info,
            session_idx=session_idx,
        ),
    ]

    # 対話履歴の取り込み
    dialogue_history = DialogueHistory(
        json_path=dialogue_history_path, override_history=override_history
    )
    logger.info("dialogue_history: %s", dialogue_history)
    if dialogue_history.stage_info is not None:
        for i, stage in enumerate(stages):
            stage.input_status(**dialogue_history.stage_info[i])

    stage_index = dialogue_history.current_stage_index

    persona_info = None

    interviewer_prompt = make_interviewer_prompt(
        name=(
            None
            if (persona_info is None or "name" not in persona_info)
            else persona_info["name"]
        )
    )
    reviewer_prompt = make_reviewer_prompt()

    while True:
        try:
            user_input = (
                input("\033[93mユーザー入力: \033[0m").encode("utf-8").decode("utf-8")
            )
            # 入力が空でないことを確認
            if not user_input.strip() and len(dialogue_history.messages) > 0:
                print("\033[91m入力が空です。再度入力してください。\033[0m")
                continue

        except UnicodeError:
            print(
                "\033[91m入力された文字列を正しく読み取れませんでした。再度入力してください。\033[0m"
            )
            continue

        dialogue_history.append_message(
            role="user",
            content=user_input,
        )

        # ステージの更新
        if stage_index >= len(stages):
            logger.info("すべての発話ステージが完了しました。対話を終了します。")
            break

        update_status_results = stages[stage_index].update_status(
            llm_service=llm_service,
            messages=dialogue_history.messages,
            interviewer_prompt=interviewer_prompt,
            reviewer_prompt=reviewer_prompt,
        )
        if "judge" not in update_status_results:
            continue

        if update_status_results["judge"]:
            next_stage_index = stage_index + 1
            if next_stage_index >= len(stages):
                logger.info("すべての発話ステージが完了しました。対話を終了します。")
                break

            stage_index = next_stage_index

        if "persona_info" in update_status_results:
            persona_info = update_status_results["persona_info"]

        # 発話生成
        interviewer_prompt = make_interviewer_prompt(
            name=(
                None
                if (persona_info is None or "name" not in persona_info)
                else persona_info["name"]
            )
        )
        reviewer_prompt = make_reviewer_prompt()
        dialogue_info = {
            "name": persona_info["name"] if persona_info is not None else None,
            "questions": question_info.get_questions_by_session(session_idx),
        }
        if dialogue_history.output_knowhow is not None:
            dialogue_info["knowhow"] = dialogue_history.output_knowhow

        response = stages[stage_index].play(
            llm_service=llm_service,
            messages=dialogue_history.messages,
            interviewer_prompt=interviewer_prompt,
            reviewer_prompt=reviewer_prompt,
            dialogue_info=dialogue_info,
        )

        print("\033[94mAI: \033[0m", response["content"])
        if "knowhow" in response:
            print("獲得ノウハウ:", response["knowhow"])
            dialogue_history.output_knowhow = response["knowhow"]
            dialogue_history.output_knowhow_format = knowhow_format

        dialogue_history.append_message_with_status(
            role="assistant",
            content=response["content"],
            current_stage_index=stage_index,
            stage_info=[stage.output_status() for stage in stages],
        )

        dialogue_history.save()
