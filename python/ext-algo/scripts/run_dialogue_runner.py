import argparse
import datetime
import os
from concurrent.futures import ThreadPoolExecutor

from dotenv import load_dotenv
from openai import AzureOpenAI
from rich.console import Console
from rich.markdown import Markdown

from knowledge_transfer import (
    SESSION_DATA_KEY,
    DialogueRunner,
    DocumentUploadResult,
    LLMServiceAdapter,
)
from knowledge_transfer.services.session import LocalSessionDataService

console = Console()
load_dotenv(override=True, verbose=True)


def main():
    # Parse command line arguments
    parser = argparse.ArgumentParser(description="Run the dialogue runner")
    parser.add_argument(
        "--upload_result_path",
        type=str,
        default="data/output/document_upload_result_寒冷地.json",
        help="Path to the upload result JSON file",
    )
    parser.add_argument(
        "--session_data_path",
        type=str,
        default=None,
        help="Path to the session data JSON file (default: auto-generated with date)",
    )
    parser.add_argument(
        "--user_info_path",
        type=str,
        default="data/output/user_info.json",
        help="Path to the user info JSON file",
    )
    parser.add_argument(
        "--output_csv_path",
        type=str,
        default="data/output/dialogue_result.csv",
        help="Path to save the dialogue result as CSV",
    )
    parser.add_argument(
        "-r",
        "--first_reload",
        action="store_true",
        help="Reload the session data if specified",
    )
    args = parser.parse_args()

    # If session_data_path is not specified, generate a date-based filename
    if args.session_data_path is None:
        current_date = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        args.session_data_path = f"data/output/session_data_{current_date}.json"

    # Create session data directory if it doesn't exist
    os.makedirs(os.path.dirname(args.session_data_path), exist_ok=True)

    # Initialize services
    # Initialize Azure OpenAI client
    client = AzureOpenAI(
        api_key=os.getenv("AZURE_OPENAI_API_KEY"),
        api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
        azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
        timeout=30.0,
        max_retries=3,
    )
    # Initialize LLM service adapter with the client
    llm_service = LLMServiceAdapter(client=client)
    session_data_service = LocalSessionDataService(
        {
            SESSION_DATA_KEY: args.session_data_path,
            "user_info": args.user_info_path,
        }
    )

    # Load upload result
    upload_result = DocumentUploadResult.from_json_file(args.upload_result_path)

    # Create DialogueRunner instance
    dialogue_runner = DialogueRunner(llm_service_adapter=llm_service)

    # Use DialogueAgentMock instead of the default DialogueAgent
    # from knowledge_transfer.dialogue_runner.agent.dialogue_agent_mock import (
    #     DialogueAgentMock,
    # )
    # dialogue_runner.dialogue_agent = DialogueAgentMock(llm_service_adapter=llm_service)

    # Initialize session with document and dialogue plan
    dialogue_runner.init_session(
        session_data_service=session_data_service,
        document_reader_result=upload_result.document_reader_result,
        dialogue_plan=upload_result.dialogue_plan,
    )

    # Check if chat is ready
    is_ready = dialogue_runner.is_chat_ready(session_data_service)
    print(f"Chat ready: {is_ready}")

    is_reloaded = args.first_reload

    if is_ready:
        # Get pages to display
        pages_to_display = dialogue_runner.get_page_numbers_to_display(
            session_data_service
        )
        print(f"Pages to display: {pages_to_display}")

        # Create thread pool for background tasks
        pool = ThreadPoolExecutor(max_workers=5)

        # Start interactive CLI chat
        print("\nStarting interactive chat. Type 'exit' to quit.")

        # セッションをリセットまたは進行させた後、最初のAIメッセージを取得して表示
        if args.first_reload:
            # セッションリセット後に空メッセージを送信して初期メッセージを取得
            result = dialogue_runner.chat_completion(
                user_message="",  # 空のメッセージを送信
                session_data_service=session_data_service,
                is_reloaded=True,  # セッションリセット/進行を実行
            )
            is_reloaded = False  # 一度リセットしたのでフラグを下げる
            print(f"\033[92mAI: {result.response}\033[0m")
            if result.display_text:
                console.print(Markdown(result.display_text))

        try:
            while True:
                user_message = input("\033[91mユーザー: \033[0m")
                if user_message.lower() == "exit":
                    break

                # Run chat completion with user input
                result = dialogue_runner.chat_completion(
                    user_message=user_message,
                    session_data_service=session_data_service,
                    is_reloaded=False,
                )
                print(f"\033[92mAI: {result.response}\033[0m")
                if result.display_text:
                    console.print(Markdown(result.display_text))

                # Run background tasks asynchronously
                pool.submit(dialogue_runner.run_background_tasks, session_data_service)

                if result.is_finished:
                    print("対話が終了しました。")
                    break

        except KeyboardInterrupt:
            print("\n対話が中断されました。")
        finally:
            # Shutdown the thread pool
            pool.shutdown(wait=True)

            # Get and save the dialogue result as CSV
            csv_str = dialogue_runner.get_result_as_csv_string(session_data_service)
            with open(args.output_csv_path, "w", encoding="utf-8") as f:
                f.write(csv_str)
            print(f"対話結果をCSVとして保存しました: {args.output_csv_path}")
    else:
        print("Chat is not ready. Please check your upload result and session data.")


if __name__ == "__main__":
    main()
