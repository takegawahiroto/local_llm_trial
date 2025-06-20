import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor
from string import Template

from dotenv import load_dotenv
from openai import AzureOpenAI

from knowledge_transfer import SESSION_DATA_KEY, DialogueRunner, DocumentUploadResult
from knowledge_transfer.core.session_data import SessionData
from knowledge_transfer.dialogue_runner.state.state_types import DialogueState
from knowledge_transfer.services.llm_v2 import (
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
)
from knowledge_transfer.services.session import LocalSessionDataService

load_dotenv(override=True, verbose=True)


class DialogueSimulateAgent:
    def __init__(
        self,
        llm_service: LLMServiceAdapter,
        topic: str,
        name: str,
        max_turns: int,
    ):
        self.llm_service = llm_service
        self.topic = topic
        self.name = name
        self.turn_count = 0
        self.max_turns = max_turns
        self.system_prompt = Template(
            """
今からとある会社の${topic}の熟練者である${name}さんになりきって「質問者の質問」に日本語で答えてください。
質問者は、熟練社員の専門領域に関連する資料から得た知識をベースに、熟練者にインタビューを行い、ノウハウを学び取る役割を持っています。
基本的には該当する資料を参照しながら会話を進めますが、個人的な質問もされるので真摯に回答してください。
回答はJSON形式で返答してください。

回答ルール：
- 回答は丁寧な口語調で音声入力をされたものとし、３〜４行にまとめます。
- 質問全体への回答を1つ返答します。箇条書きなどは使用しません。
- 回答発言以外の出力は行いません。(半角数値だけの回答はやめて下さい。)
- ノウハウの修正や補足は控えめにし、質問された内容に対して直接的に答えます。
- まとめを求められた場合は、「はい、大丈夫です」や「特に修正はありません」など簡潔に答えます。
- AIによる質問が答えづらかったり、抽象的すぎると感じられた場合は、逆質問をしたりしても構いません。

出力:
```json
{
    "content": ${name}さんの回答発言
}
```
        """
        ).substitute(
            topic=self.topic,
            name=self.name,
        )
        self.user_prompt = Template(
            """
質問者の質問:
${question}

これまでの対話履歴:
${dialogue_history}

参考資料:
${document}
"""
        )
        self.model = os.getenv("AZURE_OPENAI_MODEL_GPT4O")

    def generate_answer(
        self,
        question: str,
        document: str,
        dialogue_history: str | None = None,
    ) -> str:
        self.turn_count += 1
        if self.turn_count >= self.max_turns:
            raise ValueError("最大ターン数に達しました。対話を終了します。")

        if dialogue_history is None:
            dialogue_history = ""

        request_param = LLMRequestParam(
            model=self.model,
            system=self.system_prompt,
            messages=[
                LLMMessage(
                    role="user",
                    content=self.user_prompt.substitute(
                        question=question,
                        document=document,
                        dialogue_history=dialogue_history,
                    ),
                )
            ],
        )

        data = self.llm_service.request_json(request_param)
        content = data.get("content", "")
        return content


def main():
    # Parse command line arguments
    parser = argparse.ArgumentParser(description="Run the dialogue runner")
    parser.add_argument(
        "-m",
        "--memory_window",
        type=int,
        default=10,
        help="Number of dialogue history messages to keep in memory",
    )
    parser.add_argument(
        "-n",
        "--name",
        type=str,
        default="田中",
        help="Name of the agent",
    )
    parser.add_argument(
        "--upload_result_path",
        type=str,
        default="data/output/document_upload_result.json",
        help="Path to the upload result JSON file",
    )
    parser.add_argument(
        "--session_data_path",
        type=str,
        default="data/output/session_data.json",
        help="Path to the session data JSON file",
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
        default=False,
        help="Reload the session data if specified",
    )
    parser.add_argument(
        "--max_turns",
        type=int,
        default=30,
        help="Maximum number of turns",
    )
    args = parser.parse_args()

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

    # # Load upload result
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

    # Dialoue Simulaton
    agent = DialogueSimulateAgent(
        llm_service=llm_service,
        topic=upload_result.dialogue_plan.topic,
        name=args.name,
        max_turns=args.max_turns,
    )
    memory_window = args.memory_window

    user_message = ""
    result = ""
    is_reloaded = None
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
                print(f"\033[94m表示用テキスト: {result.display_text}\033[0m")

        try:
            while True:
                # セッションデータを取得
                while True:
                    try:
                        raw_session_data = session_data_service.get(
                            key=SESSION_DATA_KEY
                        )
                        session_data_dict = (
                            json.loads(raw_session_data)
                            if raw_session_data is not None
                            else {}
                        )
                        session_data = SessionData(**session_data_dict)
                        break
                    except:
                        print("セッションデータの取得に失敗しました。再試行します。")
                        continue
                if result != "":
                    # シミュレータに回答を生成させる
                    # 過去の対話履歴
                    filtered_messages = [
                        message
                        for message in session_data.messages
                        if (
                            message.session_idx == session_data.cur_session_idx
                            and message.content != ""
                        )
                    ][-memory_window:]

                    def get_display_role(role: str) -> str:
                        if role == "user":
                            return "熟練者"
                        elif role == "assistant":
                            return "質問者"
                        raise ValueError(f"Invalid role: {role}")

                    dialogue_history = "\n".join(
                        [
                            f"<{get_display_role(message.role)}><{message.content}></{get_display_role(message.role)}>"
                            for message in filtered_messages
                        ]
                    )
                    # ドキュメントがある場合は、そのページを取得
                    if session_data.cur_state in [DialogueState.QUESTION]:
                        # document = document_per_page[]
                        # page_numbers = upload_result.get_page_numbers()
                        document = upload_result.get_page_content(
                            pages_to_display[session_data.cur_doc_idx]
                        )
                    else:
                        document = "（ドキュメントはありません）"
                        if result.display_text:
                            document = result.display_text

                    user_message = agent.generate_answer(
                        question=result.response,
                        document=document,
                        dialogue_history=dialogue_history,
                    )
                    if not isinstance(user_message, str):
                        user_message = (
                            str(user_message) if user_message is not None else ""
                        )

                    print(f"presented document: {document}")
                    print("\033[93mSimulator:\033[0m", user_message)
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
                    print(f"\033[94m表示用テキスト: {result.display_text}\033[0m")

                if result.is_finished:
                    print("対話が終了しました。")
                    break
                # Run background tasks asynchronously
                pool.submit(dialogue_runner.run_background_tasks, session_data_service)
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
