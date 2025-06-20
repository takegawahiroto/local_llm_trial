import time
import traceback

from knowledge_transfer.dialogue.dialogue_v2 import DialogueManager
from knowledge_transfer.dialogue.question import QuestionInfo
from knowledge_transfer.services.session import LocalSessionDataService
from knowledge_transfer.utils.logger import get_logger

logger = get_logger(__name__)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Run dialogue for knowledge transfer")
    parser.add_argument(
        "-q",
        "--question_info_path",
        type=str,
        default="/home/ec2-user/toyota-knowledge-transfer-algo/data/dialogues/question_list/question_info_gear_v1.json",
        help="Path to the question info JSON file",
    )
    parser.add_argument(
        "-s",
        "--session_data_path",
        type=str,
        default=None,
        help="Path to save the session data JSON file",
    )
    parser.add_argument(
        "-c",
        "--csv_save_path",
        type=str,
        default=None,
        help="Path to save the CSV file (optional)",
    )
    parser.add_argument(
        "-k",
        "--knowhow_csv_save_path",
        type=str,
        default=None,
        help="Path to save the CSV file of knowhow (optional)",
    )
    parser.add_argument(
        "-p",
        "--skip_persona_hearing",
        action="store_true",
        help="Skip the persona hearing stage if specified",
    )
    parser.add_argument(
        "-r",
        "--first_reload",
        action="store_true",
        help="Reload the session data if specified",
    )
    args = parser.parse_args()

    question_info_path = args.question_info_path
    if args.session_data_path:
        session_data_path = args.session_data_path
    else:
        current_time = time.strftime("%Y%m%d_%H%M%S")
        session_data_path = f"/home/ec2-user/toyota-knowledge-transfer-algo/data/dialogues/sessions/test_{current_time}.json"

    if args.csv_save_path:
        csv_save_path = args.csv_save_path
    else:
        csv_save_path = session_data_path.replace(".json", ".csv")

    knowhow_csv_save_path = args.knowhow_csv_save_path
    if args.knowhow_csv_save_path:
        knowhow_csv_save_path = args.knowhow_csv_save_path
    
    question_info = QuestionInfo.from_json(file_path=question_info_path)

    # 名前だけ簡略化のために聞く
    if args.skip_persona_hearing:
        question_info.persona_q_list = question_info.persona_q_list[:1]

    session_data_service = LocalSessionDataService(
        {
            DialogueManager.SESSION_DATA_STATUS_KEY: session_data_path,
        }
    )
    dialogue_manager = DialogueManager()

    is_reloaded = args.first_reload
    try:
        while True:
            user_message = input("\033[91mユーザー: \033[0m")
            try:
                result = dialogue_manager.chat(
                    user_message=user_message,
                    question_info=question_info,
                    session_data_service=session_data_service,
                    is_reloaded=is_reloaded,
                )
                is_reloaded = False
                result.show()
                if result.is_finished:
                    dialogue_manager.store_result(
                        question_info=question_info,
                        session_data_service=session_data_service
                    )
                    csv_str = dialogue_manager.get_result_as_csv_str()
                    if knowhow_csv_save_path:
                        dialogue_manager.result_to_csv(file_path=knowhow_csv_save_path)
                    break

                # バックグラウンドで実行したいノウハウ生成タスク
                dialogue_manager.knowhow_generation_background_task(
                    question_info=question_info,
                    session_data_service=session_data_service,
                )
            except Exception:
                logger.error(f"Error: {traceback.format_exc()}")
                break

    except KeyboardInterrupt:
        print("\n対話が中断されました。")

    finally:
        status = dialogue_manager.load_status(session_data_service=session_data_service)
        status.to_csv(file_path=csv_save_path)
        print("セッションを終了します。")

"""
example

> python run_dialogue.py --q data/demo/デフ・ハイポイドギヤの基礎/question_info.json
"""
