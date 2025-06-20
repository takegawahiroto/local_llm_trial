import os
from typing import Literal

from dotenv import load_dotenv

from knowledge_transfer.dialogue.components import (
    DialogueHistory,
    DocumentBasedQuestion,
    QuestionInfo,
)
from knowledge_transfer.dialogue.components.question_update import (
    make_question_update_instructions,
)
from knowledge_transfer.dialogue.shared_setting import make_interviewer_prompt
from knowledge_transfer.utils.llm import LLMMessage, LLMRequestParam, LLMServiceAdapter
from knowledge_transfer.utils.llm_factory import get_service

load_dotenv()


def _update_question_info(
    llm_service: LLMServiceAdapter,
    question_info: QuestionInfo,
    dialogue_info: DialogueHistory,
    session_idx: int,
    model_name: str,
) -> QuestionInfo:

    update_question_list = question_info.get_questions_by_session(session_idx)
    past_knowhow = dialogue_info.output_knowhow
    past_dialogue_history = dialogue_info.messages
    persona_info = dialogue_info.stage_info[0]["persona_info"]

    if dialogue_info.output_knowhow_format == "topic_based":
        raise NotImplementedError(
            "topic_basedでの生成ノウハウを用いた質問リストアップデートは未実装です。main.pyを実行し、qa_basedでノウハウを生成したのちに実行してください"
        )

    if past_knowhow is None:
        raise ValueError(
            "ノウハウが生成されていません。main.pyを実行し、qa_basedでノウハウを生成したのちに実行してください"
        )

    if past_dialogue_history is None:
        raise ValueError(
            "対話履歴が生成されていません。main.pyを実行し、対話を実施したのちに実行してください"
        )

    interviewer_prompt = make_interviewer_prompt(
        name=(
            None
            if (persona_info is None or "name" not in persona_info)
            else persona_info["name"]
        )
    )
    instructions = make_question_update_instructions(
        update_question_list=update_question_list,
        past_dialogue_history=past_dialogue_history,
        past_knowhow=past_knowhow,
    )

    request_params = [
        LLMRequestParam(
            model=model_name,
            system=interviewer_prompt,
            messages=[LLMMessage(role="user", content=instruction)],
        )
        for instruction in instructions
    ]

    results = llm_service.request_json_parallel(request_params)

    print("推論結果 (updated_hypothesisがNoneの場合は回答仮説を更新しない)", results)

    updated_question_info = _update_hypothesis(
        question_info=question_info,
        results=results,
        update_question_list=update_question_list,
    )

    return updated_question_info


def _update_hypothesis(
    question_info: QuestionInfo,
    results: list[dict],
    update_question_list: list[DocumentBasedQuestion],
) -> QuestionInfo:
    hypothetical_answer_list = [x["updated_hypothesis"] for x in results]
    for i, question in enumerate(update_question_list):
        if hypothetical_answer_list[i] is not None:
            update_question_list[i].hypothetical_answer = hypothetical_answer_list[i]

    for i, question in enumerate(update_question_list):
        for j, question_info_question in enumerate(question_info.questions):
            if question.content == question_info_question.content:
                question_info.questions[j] = question
                break

    return question_info


def update_question(
    question_info_path: str,
    updated_question_info_save_path: str,
    dialogue_history_path: str,
    session_idx: int,
    model_name: Literal["gpt-4o", "claude_35_sonnet"] | None = None,
):
    """質問リストを更新する関数

    Args:
        question_info_path (str): 質問リストのJSONファイルパス
        updated_question_info_save_path (str): 更新後の質問リストの保存先パス
        dialogue_history_path (str): 対話履歴のJSONファイルパス
        session_idx (int): 更新したい質問リストの属するセッションのインデックス
        model_name (Literal["gpt-4o", "claude_35_sonnet"] | None, optional): 使用するLLMの種類. デフォルトはNone

    Raises:
        ValueError: サポートされていないmodel_nameが指定された場合

    Note:
        必要な環境変数:
        - AZURE_OPENAI_MODEL_GPT4O: GPT-4モデルを使用する場合
        - AWS_CLAUDE_MODEL_SONNET: Claude-3 Sonnetモデルを使用する場合
    """
    llm_service = get_service(model_name)
    dialogue_info = DialogueHistory(json_path=dialogue_history_path)
    question_info = QuestionInfo.from_json(file_path=question_info_path)

    if model_name == "gpt-4o":
        model_id = os.getenv("AZURE_OPENAI_MODEL_GPT4O")
    elif model_name == "claude_35_sonnet":
        model_id = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    else:
        raise ValueError(
            f"model_nameが{model_name}です。model_nameは'gpt-4o'または'claude_35_sonnet'を指定してください。"
        )

    updated_question_info = _update_question_info(
        llm_service=llm_service,
        question_info=question_info,
        dialogue_info=dialogue_info,
        session_idx=session_idx,
        model_name=model_id,
    )
    updated_question_info.to_json(file_path=updated_question_info_save_path)
