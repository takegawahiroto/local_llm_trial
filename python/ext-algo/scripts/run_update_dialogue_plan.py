import argparse
import os
import threading
import time
from typing import Optional

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer import (
    SESSION_DATA_KEY,
    CacheDecorator,
    DocumentUploadResult,
    LLMServiceAdapter,
)
from knowledge_transfer.dialogue_planner.gui_dialogue_planner import (
    GUIDialoguePlannerImpl,
)
from knowledge_transfer.services.session import LocalSessionDataService

if __name__ == "__main__":
    # Parse command line arguments
    parser = argparse.ArgumentParser(description="Update dialogue plan")
    parser.add_argument(
        "--upload_result_path",
        type=str,
        default="data/output/document_upload_result.json",
        help="Path to the upload result JSON file",
    )
    parser.add_argument(
        "--session_data_path",
        type=str,
        default="data/output/session_data_bak.json",
        help="Path to the session data JSON file",
    )
    parser.add_argument(
        "--user_info_path",
        type=str,
        default="data/output/user_info.json",
        help="Path to the user info JSON file",
    )
    parser.add_argument(
        "--start_page",
        type=int,
        default=50,
        help="Page number to start updating dialogue plan from",
    )
    parser.add_argument(
        "--polling_interval",
        type=float,
        default=3.0,
        help="Interval in seconds for polling chat ready status",
    )
    args = parser.parse_args()

    # 環境変数を読み込む
    load_dotenv(override=True, verbose=True)

    # Claude クライアントを初期化
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=120.0,
    )

    # LLMサービスアダプタを初期化
    llm_service = LLMServiceAdapter(client=client, max_tokens=20000, max_retries=5)

    # ローカルキャッシュを有効化
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache", verbose=True)

    # モデル名を設定
    model_name = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    print(f"Using model: {model_name}")

    # 保存済みのドキュメントアップロード結果を読み込む
    print(f"Loading document upload result from: {args.upload_result_path}")
    result = DocumentUploadResult.from_json_file(args.upload_result_path)

    # セッションデータサービスを初期化
    session_data_service = LocalSessionDataService(
        {
            SESSION_DATA_KEY: args.session_data_path,
            "user_info": args.user_info_path,
        }
    )

    # GUIDialoguePlannerを初期化
    planner = GUIDialoguePlannerImpl(
        llm_service=llm_service,
        model_name=model_name,
        timeout_minutes=10,
        max_num_questions_per_session=3,
    )

    # セッションを初期化
    print("Initializing session with document and dialogue plan...")
    planner.init_session(
        session_data_service=session_data_service,
        document_reader_result=result.document_reader_result,
        dialogue_plan=result.dialogue_plan,
    )

    # 初期のチャット準備状態を確認
    is_ready = planner.is_chat_ready(session_data_service)
    print(f"Initial chat ready status: {is_ready}")

    # 対話計画更新用の関数
    def update_plan(start_page: Optional[int] = None) -> None:
        print(f"Updating dialogue plan starting from page {start_page}...")
        planner.update_dialogue_plan(
            session_data_service=session_data_service,
            start_page=start_page,
        )
        print("Dialogue plan update thread completed.")

    # バックグラウンドで対話計画の更新を開始
    start_page = args.start_page
    thread = threading.Thread(target=update_plan, args=(start_page,))
    thread.start()
    print(
        f"Started dialogue plan update in background thread with start_page={start_page}"
    )
    time.sleep(1)

    # メインスレッドでチャット準備状態をポーリング
    polling_interval = args.polling_interval
    print(f"Polling for chat ready status every {polling_interval} seconds...")

    while True:
        ready = planner.is_chat_ready(session_data_service)
        print(f"Chat ready: {ready}")
        if ready:
            print("チャットが開始可能になりました！")
            break
        time.sleep(polling_interval)

    # 更新スレッドの終了を待つ
    thread.join()
    print("Background thread joined. All operations completed successfully.")
