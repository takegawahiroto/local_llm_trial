import time
import traceback
from pathlib import Path

import streamlit as st

from knowledge_transfer.dialogue.dialogue_v2 import DialogueManager
from knowledge_transfer.dialogue.question import QuestionInfo
from knowledge_transfer.services.session import LocalSessionDataService
from knowledge_transfer.utils.logger import get_logger

# ここをいじる
# コマンドライン引数は使えないのでやむを得ず
QUESTION_JSON = "/home/ec2-user/toyota-knowledge-transfer-algo/data/dialogues/question_list/ゴムの実務演習_filtered_20250128_0448_pick.json"
MARKDOWN_FILE = "/home/ec2-user/toyota-knowledge-transfer-algo/data/demo/EM/knowhow.md"
SESSION_DATA_DIR = "/home/ec2-user/toyota-knowledge-transfer-algo/data/_sessions"
SESSION_DATA_FILE = "20250128_EM_exp5.json"
FIRST_RELOAD = True

# 以下固定処理
logger = get_logger("streamlit_app")
session_data_path = f"{SESSION_DATA_DIR}/{SESSION_DATA_FILE}"

# ページを幅広く表示
st.set_page_config(layout="wide", page_title="ノウハウ伝承 対話デモ", page_icon="💡")
st.markdown(
    """
    <style>
        /* 全体のフォントとカラーテーマ */
        .stApp {
            font-family: 'Helvetica Neue', sans-serif;
            background-color: #f8f9fa;
            font-size: 0.9rem;
        }

        /* ヘッダーのスタイル */
        .stHeader {
            background-color: #ffffff;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }

        /* サイドバーのスタイル */
        .css-1d391kg {
            background-color: #ffffff;
            border-right: 1px solid #eee;
            font-size: 0.85rem;
        }

        /* メトリクスのスタイル */
        .stMetric {
            background-color: #ffffff;
            border-radius: 6px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.05);
            padding: 0.75rem;
            font-size: 0.85rem;
        }

        /* チャットメッセージのスタイル */
        div[data-testid="stChatMessageContainer"] {
            border-radius: 8px;
            margin: 6px 0;
            box-shadow: 0 1px 3px rgba(0,0,0,0.05);
            font-size: 0.9rem;
        }

        /* 入力フィールドのスタイル */
        .stTextInput > div > div > input {
            border-radius: 6px;
            font-size: 0.9rem;
        }

        /* ボタンのスタイル */
        .stButton > button {
            border-radius: 6px;
            background-color: #007bff;
            color: white;
            border: none;
            transition: all 0.3s ease;
            font-size: 0.85rem;
            padding: 0.4rem 0.8rem;
        }

        .stButton > button:hover {
            background-color: #0056b3;
            transform: translateY(-1px);
        }
    </style>
""",
    unsafe_allow_html=True,
)

# セッション状態の初期化
if "dialogue_manager" not in st.session_state:
    st.session_state.dialogue_manager = DialogueManager()
if "is_reloaded" not in st.session_state:
    st.session_state.is_reloaded = FIRST_RELOAD
if "is_finished" not in st.session_state:
    st.session_state.is_finished = False
if "session_data_service" not in st.session_state:
    st.session_state.session_data_service = LocalSessionDataService(
        {DialogueManager.SESSION_DATA_STATUS_KEY: session_data_path}
    )
if "csv_save_path" not in st.session_state:
    st.session_state.csv_save_path = session_data_path.replace(".json", ".csv")
if "knowhow_csv_save_path" not in st.session_state:
    st.session_state.knowhow_csv_save_path = session_data_path.replace(
        ".json", "_knowhow.csv"
    )

# 設定とステータス表示用のサイドバー
with st.sidebar:
    st.header("🛠️ 設定", help=None)
    st.info(f"📄 質問情報JSONファイル: {Path(QUESTION_JSON).name}")
    st.info(f"📝 Markdownファイル: {Path(MARKDOWN_FILE).name}")

    # 現在のステータスを表示
    if hasattr(st.session_state, "dialogue_manager"):
        status = st.session_state.dialogue_manager.load_status(
            session_data_service=st.session_state.session_data_service
        )

        st.subheader("📊 現在のステータス", help=None)

        # ステータス情報をカード形式で表示
        col1, col2 = st.columns(2)
        with col1:
            st.metric("📚 文書インデックス", status.cur_doc_idx)
            st.metric("❓ 質問インデックス", status.cur_q_idx)
            st.metric("⭐ 最後の満足度スコア", status.last_satisfaction_score)
        with col2:
            st.metric("🔄 セッションインデックス", status.cur_session_idx)
            st.metric("📈 現在のステージ", status.cur_stage)
            st.metric("🕒 残りターン数", status.remaining_turns or "NA")
        st.metric(
            "🕒 総対話時間",
            (
                f"{int(status.get_total_turn_time())}秒"
                if status.get_total_turn_time()
                else "NA"
            ),
        )

        st.markdown("### 📚 知識収集状況")
        # QAベースのノウハウ
        with st.expander(
            f"💡 QAベースのノウハウ ({len(status.qa_based_knowhow_list)}件)"
        ):
            if status.qa_based_knowhow_list:
                for i, knowhow in enumerate(status.qa_based_knowhow_list, 1):
                    st.markdown(
                        f"""
                        <div style='background-color: white; padding: 12px; border-radius: 8px; margin: 8px 0; font-size: 0.9rem; border: 1px solid #eee;'>
                            <div style='color: #666; font-size: 0.8rem; margin-bottom: 4px;'>
                                セッション {knowhow.session_idx} / 文書 {knowhow.doc_idx}
                            </div>
                            <div style='font-weight: 500;'>
                                {i}. {knowhow.content[0].question}
                            </div>
                            <div style='color: #444; margin-top: 4px; font-size: 0.85rem;'>
                                {knowhow.content[0].answer}
                            </div>
                        </div>
                    """,
                        unsafe_allow_html=True,
                    )

        # トピックベースのノウハウ
        with st.expander(
            f"🎯 トピックベースのノウハウ ({len(status.topic_based_knowhow_list)}件)"
        ):
            if status.topic_based_knowhow_list:
                for i, knowhow in enumerate(status.topic_based_knowhow_list, 1):
                    st.markdown(
                        f"""
                        <div style='background-color: white; padding: 12px; border-radius: 8px; margin: 8px 0; font-size: 0.9rem; border: 1px solid #eee;'>
                            <div style='color: #666; font-size: 0.8rem; margin-bottom: 4px;'>
                                セッション {knowhow.session_idx} / 文書 {knowhow.doc_idx}
                            </div>
                            <div style='font-weight: 500;'>
                                {i}. {knowhow.topic}
                            </div>
                            <div style='color: #444; margin-top: 4px; font-size: 0.85rem;'>
                                {len(knowhow.content)}件の知識:
                            </div>
                            <div style='margin-left: 12px; margin-top: 8px;'>
                                {chr(10).join([
                                    f'''• {item.knowhow}<br>
                                    <span style="color: #666; font-size: 0.8rem; margin-left: 16px;">
                                        階層: {item.layer} | 類型: {item.knowhow_type.major_category} > {item.knowhow_type.minor_category}
                                    </span><br>'''
                                    for item in knowhow.content
                                ])}
                            </div>
                        </div>
                    """,
                        unsafe_allow_html=True,
                    )

        # 熟練者の経験談を聞くための質問プラン
        with st.expander("📖 熟練者の経験談質問プラン"):
            expert_story_plan = status.get_expert_story_plan()
            if expert_story_plan:
                plan_str = expert_story_plan.to_str().replace("\n", "<br>")
                st.markdown(
                    f"""
                    <div style='background-color: white; padding: 12px; border-radius: 8px; margin: 8px 0; font-size: 0.9rem; border: 1px solid #eee;'>
                        {plan_str}
                    </div>
                    """,
                    unsafe_allow_html=True,
                )

# メインのチャットコンテナ
chat_container = st.container()

# 質問情報とMarkdownファイルの読み込み
question_info = QuestionInfo.from_json(file_path=QUESTION_JSON)
markdown_base_dir = Path(MARKDOWN_FILE).parent
with open(MARKDOWN_FILE, "r", encoding="utf-8") as f:
    markdown_content = f.read()

    # 画像パスを検出して base64 エンコードに変換
    import base64
    import re

    def encode_image(match):
        image_path = markdown_base_dir / "images" / match.group(1)
        try:
            image_bytes = image_path.read_bytes()
            image_encoded = base64.b64encode(image_bytes).decode()
            image_ext = image_path.suffix.lstrip(".")
            return f'src="data:image/{image_ext};base64,{image_encoded}"'
        except Exception as e:
            logger.error(f"画像の変換に失敗: {str(e)}")
            return match.group(0)  # 変換に失敗した場合は元のパスを返す

    # Markdown内の画像パスをbase64エンコードに置換
    markdown_content = re.sub(
        r'src="\.\/images\/([^"]+)"', encode_image, markdown_content
    )

# チャットUIの設定
with chat_container:
    st.markdown(
        """
        <style>
            /* 共通のコンテナスタイル */
            .content-container {
                background-color: #ffffff;
                border-radius: 8px;
                box-shadow: 0 1px 4px rgba(0,0,0,0.1);
                margin: 8px;
                font-size: 0.9rem;
            }

            /* チャットメッセージのスタイル */
            div.user-message {
                background-color: #007bff;
                color: white;
                border-radius: 16px 16px 4px 16px;
                padding: 8px 12px;
                margin: 4px 0;
                font-size: 0.9rem;
            }

            div.assistant-message {
                background-color: #f1f3f4;
                border-radius: 16px 16px 16px 4px;
                padding: 8px 12px;
                margin: 4px 0;
                font-size: 0.9rem;
            }
        </style>
    """,
        unsafe_allow_html=True,
    )

    # 2カラムレイアウトを作成
    left_col, right_col = st.columns([1, 1])

    # 左カラム: Markdownコンテンツ
    with left_col:
        st.markdown(markdown_content, unsafe_allow_html=True)

    # 右カラム: チャット履歴
    with right_col:
        status = st.session_state.dialogue_manager.load_status(
            session_data_service=st.session_state.session_data_service
        )
        for i, message in enumerate(status.messages):
            if message.role == "user":
                st.chat_message("user").write(message.content)
            else:
                st.chat_message("assistant").write(message.content)
                if message.display_text:
                    st.chat_message("assistant").write(f"\n{message.display_text}")

# チャット入力
if prompt := st.chat_input(
    "💭 メッセージを入力してください...", disabled=st.session_state.is_finished
):
    with right_col:
        st.chat_message("user").write(prompt)

    try:
        logger.info(f"is_reloaded: {st.session_state.is_reloaded}")
        result = st.session_state.dialogue_manager.chat(
            user_message=prompt,
            question_info=question_info,
            session_data_service=st.session_state.session_data_service,
            is_reloaded=st.session_state.is_reloaded,
        )
        st.session_state.is_reloaded = False

        result.show()
        response = result.response
        display_text = result.display_text

        with right_col:
            if response:
                st.chat_message("assistant").write(response)
            if display_text:
                st.chat_message("assistant").write(f"\n{display_text}")

        if result.is_finished:
            st.session_state.is_finished = result.is_finished
            st.session_state.dialogue_manager.store_result(
                question_info=question_info,
                session_data_service=st.session_state.session_data_service,
            )
            status = st.session_state.dialogue_manager.load_status(
                session_data_service=st.session_state.session_data_service
            )
            status.to_csv(file_path=st.session_state.csv_save_path)

            if st.session_state.knowhow_csv_save_path:
                st.session_state.dialogue_manager.result_to_csv(
                    file_path=st.session_state.knowhow_csv_save_path
                )
            st.success("✨ 対話が完了しました！結果が保存されました。")

        st.session_state.dialogue_manager.knowhow_generation_background_task(
            question_info=question_info,
            session_data_service=st.session_state.session_data_service,
        )
        st.rerun()

    except Exception as e:
        st.error(f"⚠️ エラーが発生しました: {str(e)}")
        logger.error(f"エラー: {traceback.format_exc()}")
